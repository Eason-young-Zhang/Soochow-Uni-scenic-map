const test = require("node:test");
const assert = require("node:assert/strict");

const dbModule = require("../src/db");
const imageService = require("../src/services/imageService");
const flowerService = require("../src/services/flowerService");
const repositorySkill = require("../src/skills/submission/repositorySkill");
const mapperSkill = require("../src/skills/submission/mapperSkill");

const agentPath = require.resolve("../src/agents/submissionAgent");

function loadAgentFresh() {
  delete require.cache[agentPath];
  return require(agentPath);
}

function withPatchedMethods(patches, run) {
  const restores = patches.map(({ target, method, value }) => {
    const original = target[method];
    target[method] = value;
    return () => {
      target[method] = original;
    };
  });

  try {
    return run();
  } finally {
    restores.reverse().forEach((restore) => restore());
    delete require.cache[agentPath];
  }
}

test("submissionAgent.createSubmission orchestrates validation, image processing and persistence", async () => {
  const insertCalls = [];
  const mappedRows = [];

  await withPatchedMethods([
    {
      target: dbModule,
      method: "getDb",
      value: () => ({ name: "fake-db" })
    },
    {
      target: imageService,
      method: "processUploadedImage",
      value: async () => ({
        imageUrl: "/uploads/example-processed.jpg",
        imageOriginalName: "example.jpg"
      })
    },
    {
      target: repositorySkill,
      method: "insertSubmissionWithImages",
      value: (db, values, images) => {
        insertCalls.push({ db, values, images });
        return { id: 1, ...values, __images: images };
      }
    },
    {
      target: mapperSkill,
      method: "mapSubmission",
      value: (row) => {
        mappedRows.push(row);
        return { id: row.id, name: row.name, reviewStatus: row.review_status };
      }
    }
  ], async () => {
    const agent = loadAgentFresh();
    const result = await agent.createSubmission({
      file: { originalname: "example.jpg" },
      thumbnailFile: null,
      body: {
        name: "  晚樱 ",
        type: " sakura ",
        status: " 盛开 ",
        month: "3",
        flowerTags: JSON.stringify(["樱花"]),
        lng: "120.6418",
        lat: "31.2991"
      }
    });

    assert.deepEqual(result, {
      id: 1,
      name: "晚樱",
      reviewStatus: "pending"
    });
    assert.equal(insertCalls.length, 1);
    assert.equal(insertCalls[0].values.months_json, "[3]");
    assert.equal(insertCalls[0].values.image_url, "/uploads/example-processed.jpg");
    assert.equal(insertCalls[0].values.review_status, "pending");
    assert.equal(insertCalls[0].images.length, 1);
    assert.equal(insertCalls[0].images[0].imageUrl, "/uploads/example-processed.jpg");
    assert.equal(mappedRows.length, 1);
  });
});

test("submissionAgent.createSubmission cleans up processed image when insert fails", async () => {
  const cleaned = [];

  await assert.rejects(
    withPatchedMethods([
      {
        target: dbModule,
        method: "getDb",
        value: () => ({ transaction: (fn) => fn })
      },
      {
        target: imageService,
        method: "processUploadedImage",
        value: async () => ({
          imageUrl: "/uploads/broken-processed.jpg",
          imageOriginalName: "broken.jpg"
        })
      },
      {
        target: imageService,
        method: "cleanupProcessedImage",
        value: (imageUrl) => {
          cleaned.push(imageUrl);
        }
      },
      {
        target: repositorySkill,
        method: "insertSubmissionWithImages",
        value: () => {
          throw new Error("insert failed");
        }
      }
    ], async () => {
      const agent = loadAgentFresh();
      await agent.createSubmission({
        file: { originalname: "broken.jpg" },
        thumbnailFile: null,
        body: {
          name: "晚樱",
          type: "sakura",
          status: "盛开",
          month: 3,
          lng: 121.5,
          lat: 31.2
        }
      });
    }),
    /insert failed/
  );

  assert.deepEqual(cleaned, ["/uploads/broken-processed.jpg"]);
});

test("submissionAgent.reviewSubmission approves submissions and links flowers", () => {
  const reviewCalls = [];
  const approvedCalls = [];
  const flowerInsertCalls = [];
  const rowsById = new Map([
    [5, { id: 5, approved_flower_id: null, review_status: "pending" }]
  ]);

  withPatchedMethods([
    {
      target: dbModule,
      method: "getDb",
      value: () => ({ transaction: (fn) => fn })
    },
    {
      target: repositorySkill,
      method: "getSubmissionRowById",
      value: (db, id) => rowsById.get(id)
    },
    {
      target: repositorySkill,
      method: "listSubmissionImageRows",
      value: () => []
    },
    {
      target: repositorySkill,
      method: "updateSubmissionReviewRow",
      value: (db, id, payload) => {
        reviewCalls.push(payload);
        const row = { id, approved_flower_id: null, review_status: payload.reviewStatus };
        rowsById.set(id, row);
        return row;
      }
    },
    {
      target: repositorySkill,
      method: "updateSubmissionApprovedFlower",
      value: (db, id, flowerId) => {
        approvedCalls.push({ id, flowerId });
        const row = { ...(rowsById.get(id) || {}), id, approved_flower_id: flowerId, review_status: "approved" };
        rowsById.set(id, row);
        return row;
      }
    },
    {
      target: flowerService,
      method: "insertFlowerFromSubmission",
      value: (row) => {
        flowerInsertCalls.push(row);
        return 42;
      }
    },
    {
      target: mapperSkill,
      method: "mapSubmission",
      value: (row) => row
    }
  ], () => {
    const agent = loadAgentFresh();
    const result = agent.reviewSubmission({
      id: 5,
      reviewStatus: "approved"
    });

    assert.equal(result.approved_flower_id, 42);
    assert.equal(reviewCalls.length, 1);
    assert.equal(reviewCalls[0].reviewStatus, "approved");
    assert.equal(flowerInsertCalls.length, 1);
    assert.deepEqual(approvedCalls, [{ id: 5, flowerId: 42 }]);
  });
});

test("submissionAgent.reviewSubmission rolls back linked flower on rejected status", () => {
  const softDeleteCalls = [];

  withPatchedMethods([
    {
      target: dbModule,
      method: "getDb",
      value: () => ({ transaction: (fn) => fn })
    },
    {
      target: repositorySkill,
      method: "getSubmissionRowById",
      value: () => ({ id: 9, approved_flower_id: 50, review_status: "pending" })
    },
    {
      target: repositorySkill,
      method: "listSubmissionImageRows",
      value: () => []
    },
    {
      target: repositorySkill,
      method: "updateSubmissionReviewRow",
      value: () => ({ id: 9, approved_flower_id: 50, review_status: "rejected" })
    },
    {
      target: flowerService,
      method: "softDeleteSubmissionFlower",
      value: (submissionId) => {
        softDeleteCalls.push(submissionId);
      }
    },
    {
      target: mapperSkill,
      method: "mapSubmission",
      value: (row) => row
    }
  ], () => {
    const agent = loadAgentFresh();
    const result = agent.reviewSubmission({
      id: 9,
      reviewStatus: "rejected"
    });

    assert.equal(result.review_status, "pending");
    assert.deepEqual(softDeleteCalls, [9]);
  });
});
