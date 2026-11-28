const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");

const serverDir = path.resolve(__dirname, "..");
const sampleImagePath = path.join(__dirname, "fixtures", "sample.jpg");

function randomPort() {
  return 34000 + Math.floor(Math.random() * 1000);
}

async function waitForServer(baseUrl, child, getLogs, timeoutMs = 15000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(`test server exited early with code ${child.exitCode}\n${getLogs()}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) {
        return;
      }
    } catch (error) {
      // Retry until timeout while server is starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`test server did not become ready within ${timeoutMs}ms\n${getLogs()}`);
}

async function stopServer(server) {
  if (!server) return;
  if (server.child.exitCode === null) {
    server.child.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (server.child.exitCode === null) {
          server.child.kill("SIGKILL");
        }
      }, 3000);
      server.child.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
  await fs.rm(server.sandboxDir, { recursive: true, force: true });
}

async function startServer(overrides = {}, { mockAmap = false } = {}) {
  const sandboxDir = await fs.mkdtemp(path.join(os.tmpdir(), "suda-blossom-map-test-"));
  const uploadsDir = path.join(sandboxDir, "uploads");
  await fs.mkdir(uploadsDir, { recursive: true });
  const port = randomPort();
  let logs = "";
  const startup = "require('./src/db').initDb({seedDemo:true}); require('./src/app')";
  const mockFetch = `global.fetch = async (url, options) => {
    const target = new URL(url);
    const body = {
      origin: target.origin, path: target.pathname, securityCode: target.searchParams.get("jscode"),
      input: target.searchParams.get("keywords"), redirect: options.redirect
    };
    return target.pathname === "/redirect"
      ? Response.redirect("https://example.invalid/")
      : Response.json(body);
  };`;
  const child = spawn(process.execPath, ["-e", mockAmap ? mockFetch + startup : startup], {
    cwd: serverDir,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      DB_PATH: ":memory:",
      UPLOAD_DIR: uploadsDir,
      ADMIN_LOG_PATH: path.join(sandboxDir, "admin-audit.log"),
      NODE_ENV: "test",
      ADMIN_AUTH_BYPASS: "1",
      ADMIN_USERNAME: "",
      ADMIN_PASSWORD: "",
      AMAP_JS_KEY: "",
      AMAP_SECURITY_JSCODE: "",
      AMAP_SERVICE_HOST: "/_AMapService",
      AMAP_WEATHER_KEY: "",
      ALLOWED_ORIGIN: "*",
      TRUSTED_PROXIES: "",
      V2_PUBLIC_WRITES_ENABLED: "1",
      ...overrides
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  child.stdout.on("data", (chunk) => {
    logs += String(chunk);
  });
  child.stderr.on("data", (chunk) => {
    logs += String(chunk);
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForServer(baseUrl, child, () => logs);
  } catch (error) {
    await stopServer({ child, sandboxDir });
    throw error;
  }
  return {
    baseUrl,
    child,
    logs: () => logs,
    sandboxDir,
    uploadsDir
  };
}

async function createImageBlob() {
  const buffer = await fs.readFile(sampleImagePath);
  return new Blob([buffer], { type: "image/jpeg" });
}

async function postSubmission(baseUrl, fields = {}) {
  const imageBlob = fields.__imageBlob || await createImageBlob();
  const form = new FormData();
  if (Array.isArray(fields.__imageBlobs) && fields.__imageBlobs.length) {
    fields.__imageBlobs.forEach((blob, index) => {
      form.append("images", blob, `sample-${index + 1}.jpg`);
    });
  } else {
    form.append("image", imageBlob, fields.__imageName || "sample.jpg");
  }

  const defaults = {
    name: "测试晚樱",
    type: "sakura",
    status: "盛开",
    month: "3",
    locationText: "光华楼前",
    note: "接口集成测试",
    lng: "120.6418",
    lat: "31.2991",
    locationSource: "manual-map"
  };

  const payload = { ...defaults, ...fields };
  Object.entries(payload).forEach(([key, value]) => {
    if (key.startsWith("__")) return;
    if (value === undefined) return;
    form.append(key, String(value));
  });

  return fetch(`${baseUrl}/api/submissions`, {
    method: "POST",
    body: form
  });
}

async function patchJson(baseUrl, route, body) {
  return fetch(`${baseUrl}${route}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
}

test("AMap proxy pins upstream, rejects redirects and keeps query strings out of request logs", async () => {
  const server = await startServer({ AMAP_SECURITY_JSCODE: "proxy-test-code" }, { mockAmap: true });
  try {
    const base = server.baseUrl + "/_AMapService";
    const query = "proxy-test-query";
    for (const prefix of [base, server.baseUrl + "/_amapservice"]) {
      const normal = await fetch(prefix + "/v3/place/text?keywords=" + query + "&jscode=caller-value");
      assert.equal(normal.status, 200);
      assert.deepEqual(await normal.json(), {
        origin: "https://restapi.amap.com", path: "/v3/place/text",
        securityCode: "proxy-test-code", input: query, redirect: "manual"
      });
    }
    for (const path of [".example.invalid/v3/place/text", "//example.invalid/v3/place/text"]) {
      const invalid = await fetch(base + path);
      assert.ok([400, 404].includes(invalid.status));
    }
    const redirect = await fetch(base + "/redirect?keywords=" + query, { redirect: "manual" });
    assert.equal(redirect.status, 502);
    assert.equal(redirect.headers.get("location"), null);
    assert.doesNotMatch(server.logs(), /proxy-test-query|caller-value|proxy-test-code/);
  } finally {
    await stopServer(server);
  }
});

test("public HTML keeps a weather-only API key out of the browser", async () => {
  const server = await startServer({ AMAP_WEATHER_KEY: "server-only-test-key" });
  try {
    const response = await fetch(server.baseUrl + "/SUDA-Blossom-Map.html");
    assert.equal(response.status, 200);
    assert.equal((await response.text()).includes("server-only-test-key"), false);
  } finally {
    await stopServer(server);
  }
});

test("public v2 write endpoints are gated during rollout", async () => {
  const server = await startServer({ V2_PUBLIC_WRITES_ENABLED: "0" });
  try {
    const form = new FormData();
    form.append("payload", JSON.stringify({
      kind: "observation", clientRequestId: "11111111-1111-4111-8111-111111111111",
      receiptToken: "b".repeat(32), consentVersion: "example-v1", months: [3],
      vantage: { lng: 121.51, lat: 31.3 }, vantageSource: "manual-map",
      subject: { lng: 121.52, lat: 31.31 }
    }));
    form.append("images", await createImageBlob(), "sample.jpg");
    const response = await fetch(server.baseUrl + "/api/v2/submissions", { method: "POST", body: form });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, "V2_PUBLIC_WRITES_DISABLED");
  } finally {
    await stopServer(server);
  }
});

test("v2 rejects malformed consent version strings", async () => {
  const server = await startServer();
  try {
    const form = new FormData();
    form.append("payload", JSON.stringify({
      kind: "observation", clientRequestId: "22222222-2222-4222-8222-222222222222",
      receiptToken: "c".repeat(32), consentVersion: "bad version!", months: [3],
      vantage: { lng: 121.51, lat: 31.3 }, vantageSource: "manual-map",
      subject: { lng: 121.52, lat: 31.31 }
    }));
    form.append("images", await createImageBlob(), "sample.jpg");
    const response = await fetch(server.baseUrl + "/api/v2/submissions", { method: "POST", body: form });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, "INVALID_INPUT");
  } finally {
    await stopServer(server);
  }
});

test("legacy v1 approvals stay out of public v2 observations and public flower DTO", async () => {
  const server = await startServer();
  try {
    const created = await postSubmission(server.baseUrl, { name: "旧流程观测" });
    assert.equal(created.status, 201);
    const body = await created.json();
    const approve = await patchJson(server.baseUrl, `/api/submissions/${body.id}/review`, { reviewStatus: "approved" });
    assert.equal(approve.status, 200);
    const { approvedFlowerId } = await approve.json();
    const observations = await (await fetch(`${server.baseUrl}/api/v2/flowers/${approvedFlowerId}/observations`)).json();
    assert.deepEqual(observations.items, [], "legacy contract rows must not leak into public v2 observations");
    const detail = await (await fetch(`${server.baseUrl}/api/v2/flowers/${approvedFlowerId}`)).json();
    assert.equal("submissionId" in detail, false);
    assert.equal("sourceKind" in detail, false);
    assert.equal("deletedAt" in detail, false);
    assert.equal(detail.locationSource, "manual-map");
  } finally {
    await stopServer(server);
  }
});

test("v1 primary image selection drives the public cover image", async () => {
  const server = await startServer();
  try {
    const created = await postSubmission(server.baseUrl, { name: "主图一致性", __imageBlobs: [await createImageBlob(), await createImageBlob()] });
    assert.equal(created.status, 201);
    const body = await created.json();
    const approve = await patchJson(server.baseUrl, `/api/submissions/${body.id}/review`, { reviewStatus: "approved" });
    assert.equal(approve.status, 200);
    const { approvedFlowerId } = await approve.json();
    const before = await (await fetch(`${server.baseUrl}/api/flowers/${approvedFlowerId}`)).json();
    const target = before.images[1];
    const setPrimary = await patchJson(server.baseUrl, `/api/flowers/${approvedFlowerId}/images/${target.id}/thumbnail`, {});
    assert.equal(setPrimary.status, 200);
    const after = await (await fetch(`${server.baseUrl}/api/flowers/${approvedFlowerId}`)).json();
    assert.equal(after.coverImageUrl, target.imageUrl);
  } finally {
    await stopServer(server);
  }
});

test("POST /api/submissions creates a pending submission and generated upload assets", async () => {
  const server = await startServer();
  try {
    const response = await postSubmission(server.baseUrl);
    assert.equal(response.status, 201);
    const body = await response.json();

    assert.equal(body.name, "测试晚樱");
    assert.equal(body.reviewStatus, "pending");
    assert.match(body.imageUrl, /^\/uploads\/.+-processed\.jpg$/);
    assert.match(body.cardUrl, /^\/uploads\/.+-card256\.jpg$/);

    const listResponse = await fetch(`${server.baseUrl}/api/submissions`);
    assert.equal(listResponse.status, 200);
    const listBody = await listResponse.json();
    assert.equal(listBody.items.length, 1);
    assert.equal(listBody.items[0].id, body.id);

    const adminLiteResponse = await fetch(`${server.baseUrl}/api/submissions?view=admin-lite`);
    const adminLiteBody = await adminLiteResponse.json();
    assert.equal(adminLiteBody.items[0].cardUrl, body.cardUrl);

    const uploadFiles = await fs.readdir(server.uploadsDir);
    assert.equal(uploadFiles.filter((file) => file.endsWith("-processed.jpg")).length, 1);
    assert.equal(uploadFiles.filter((file) => file.endsWith("-marker64.jpg")).length, 1);
    assert.equal(uploadFiles.filter((file) => file.endsWith("-card256.jpg")).length, 1);
  } finally {
    await stopServer(server);
  }
});

test("POST /api/submissions stores up to three images and approval copies gallery to flower", async () => {
  const server = await startServer();
  try {
    const imageBlob = await createImageBlob();
    const response = await postSubmission(server.baseUrl, {
      name: "多图投稿测试",
      __imageBlobs: [imageBlob, imageBlob, imageBlob]
    });
    assert.equal(response.status, 201);
    const body = await response.json();

    assert.equal(body.images.length, 3);
    assert.equal(body.images[0].isPrimary, true);
    assert.match(body.images[1].imageUrl, /^\/uploads\/.+-processed\.jpg$/);

    const approveResponse = await patchJson(server.baseUrl, `/api/submissions/${body.id}/review`, {
      reviewStatus: "approved"
    });
    assert.equal(approveResponse.status, 200);
    const approved = await approveResponse.json();
    assert.ok(Number(approved.approvedFlowerId) > 0);

    const flowerDetailResponse = await fetch(`${server.baseUrl}/api/flowers/${approved.approvedFlowerId}`);
    assert.equal(flowerDetailResponse.status, 200);
    const flowerDetail = await flowerDetailResponse.json();
    assert.equal(flowerDetail.images.length, 3);
    assert.equal(flowerDetail.galleryImages.length, 3);
    for (let count=3; count<9; count++) {
      const form=new FormData(); form.append('image',imageBlob,`gallery-${count}.jpg`);
      const added=await fetch(`${server.baseUrl}/api/flowers/${approved.approvedFlowerId}/images`,{method:'POST',body:form});
      assert.equal(added.status,200);
    }
    const fullGallery=await (await fetch(`${server.baseUrl}/api/flowers/${approved.approvedFlowerId}`)).json();
    assert.equal(fullGallery.images.length,9);
    const filesBefore=(await fs.readdir(server.uploadsDir)).sort();
    const extra=new FormData(); extra.append('image',imageBlob,'extra.jpg');
    const overflow=await fetch(`${server.baseUrl}/api/flowers/${approved.approvedFlowerId}/images`,{method:'POST',body:extra});
    assert.equal(overflow.status,400);
    assert.deepEqual((await fs.readdir(server.uploadsDir)).sort(),filesBefore);

  } finally {
    await stopServer(server);
  }
});

test("POST /api/submissions rejects invalid payload with BAD_REQUEST", async () => {
  const server = await startServer();
  try {
    const response = await postSubmission(server.baseUrl, {
      month: "13"
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error, "BAD_REQUEST");
    assert.match(body.message, /month must be between 1 and 12/);
  } finally {
    await stopServer(server);
  }
});

test("PATCH /api/submissions/:id/review approves then soft-deletes linked flower on reject", async () => {
  const server = await startServer();
  try {
    const createResponse = await postSubmission(server.baseUrl, {
      name: "审核链路测试"
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();

    const approveResponse = await patchJson(server.baseUrl, `/api/submissions/${created.id}/review`, {
      reviewStatus: "approved"
    });
    assert.equal(approveResponse.status, 200);
    const approved = await approveResponse.json();
    assert.equal(approved.reviewStatus, "approved");
    assert.ok(Number(approved.approvedFlowerId) > 0);

    const flowersResponse = await fetch(`${server.baseUrl}/api/flowers?view=admin-lite&includeDeleted=1`);
    assert.equal(flowersResponse.status, 200);
    const flowersBody = await flowersResponse.json();
    const linkedFlower = flowersBody.items.find((item) => Number(item.submissionId) === Number(created.id));
    assert.ok(linkedFlower, "approved submission should create a linked flower");
    assert.equal(linkedFlower.sourceKind, "submission-approved");
    assert.equal(linkedFlower.deletedAt, "");

    const rejectResponse = await patchJson(server.baseUrl, `/api/submissions/${created.id}/review`, {
      reviewStatus: "rejected"
    });
    assert.equal(rejectResponse.status, 200);
    const rejected = await rejectResponse.json();
    assert.equal(rejected.reviewStatus, "rejected");

    const flowersAfterRejectResponse = await fetch(`${server.baseUrl}/api/flowers?view=admin-lite&includeDeleted=1`);
    const flowersAfterRejectBody = await flowersAfterRejectResponse.json();
    const deletedFlower = flowersAfterRejectBody.items.find((item) => Number(item.submissionId) === Number(created.id));
    assert.ok(deletedFlower, "linked flower should still be traceable after soft delete");
    assert.notEqual(String(deletedFlower.deletedAt || "").trim(), "");

    const rejectedListResponse = await fetch(`${server.baseUrl}/api/submissions?reviewStatus=rejected`);
    const rejectedListBody = await rejectedListResponse.json();
    assert.equal(rejectedListBody.items.length, 1);
    assert.equal(rejectedListBody.items[0].id, created.id);
  } finally {
    await stopServer(server);
  }
});

test("GET /api/submissions/:id and PATCH /api/submissions/:id reflect updated submission fields", async () => {
  const server = await startServer();
  try {
    const createResponse = await postSubmission(server.baseUrl, {
      name: "更新前名称",
      locationText: "更新前位置"
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json();

    const detailResponse = await fetch(`${server.baseUrl}/api/submissions/${created.id}`);
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.name, "更新前名称");
    assert.equal(detail.locationText, "更新前位置");

    const updateResponse = await patchJson(server.baseUrl, `/api/submissions/${created.id}`, {
      name: "更新后名称",
      locationText: "更新后位置",
      status: "初放",
      month: 4,
      flowerTags: ["樱花", "四月回归"]
    });
    assert.equal(updateResponse.status, 200);
    const updated = await updateResponse.json();
    assert.equal(updated.name, "更新后名称");
    assert.equal(updated.locationText, "更新后位置");
    assert.equal(updated.status, "初放");
    assert.deepEqual(updated.months, [4]);
    assert.deepEqual(updated.flowerTags, ["樱花", "四月回归"]);
  } finally {
    await stopServer(server);
  }
});

test("POST /api/submissions rejects unsupported upload file types", async () => {
  const server = await startServer();
  try {
    const response = await postSubmission(server.baseUrl, {
      __imageBlob: new Blob(["plain-text"], { type: "text/plain" }),
      __imageName: "note.txt"
    });
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.equal(body.error, "UNSUPPORTED_FILE_TYPE");
    assert.match(body.message, /Only JPEG, PNG, and WEBP are supported/);
  } finally {
    await stopServer(server);
  }
});

test("PATCH /api/submissions/:id/review can roll approved submissions back to pending and keep flower soft-deleted", async () => {
  const server = await startServer();
  try {
    const createResponse = await postSubmission(server.baseUrl, {
      name: "回滚测试"
    });
    const created = await createResponse.json();

    const approveResponse = await patchJson(server.baseUrl, `/api/submissions/${created.id}/review`, {
      reviewStatus: "approved"
    });
    assert.equal(approveResponse.status, 200);

    const pendingResponse = await patchJson(server.baseUrl, `/api/submissions/${created.id}/review`, {
      reviewStatus: "pending"
    });
    assert.equal(pendingResponse.status, 200);
    const pending = await pendingResponse.json();
    assert.equal(pending.reviewStatus, "pending");

    const flowersResponse = await fetch(`${server.baseUrl}/api/flowers?view=admin-lite&includeDeleted=1`);
    const flowersBody = await flowersResponse.json();
    const linkedFlower = flowersBody.items.find((item) => Number(item.submissionId) === Number(created.id));
    assert.ok(linkedFlower);
    assert.notEqual(String(linkedFlower.deletedAt || "").trim(), "");

    const pendingListResponse = await fetch(`${server.baseUrl}/api/submissions?reviewStatus=pending`);
    const pendingListBody = await pendingListResponse.json();
    assert.equal(pendingListBody.items.length, 1);
    assert.equal(pendingListBody.items[0].id, created.id);
  } finally {
    await stopServer(server);
  }
});

async function login(server) {
  const response = await fetch(`${server.baseUrl}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'operator', password: 'test-only-password' })
  });
  assert.equal(response.status, 200);
  return response.headers.get('set-cookie').split(';')[0];
}
const protectedEnv = { ADMIN_AUTH_BYPASS: '0', ADMIN_USERNAME: 'operator', ADMIN_PASSWORD: 'test-only-password' };

test('authenticated lifecycle preserves formal edits, archives and media boundaries', async () => {
  const server = await startServer(protectedEnv);
  try {
    const cookie = await login(server);
    const admin = (route, method='GET', body) => fetch(server.baseUrl + route, {
      method, headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const image = await createImageBlob();
    const response = await postSubmission(server.baseUrl, {__imageBlobs:[image,image,image]});
    assert.equal(response.status, 201);
    const item = await response.json();
    assert.equal((await fetch(server.baseUrl + '/api/submissions')).status, 401);
    assert.equal((await fetch(server.baseUrl + item.imageUrl)).status, 404);
    assert.equal((await admin(item.imageUrl)).status, 200);
    const archiveUrls = item.images.flatMap(image => [image.imageUrl, image.thumbnailUrl, image.markerUrl, image.cardUrl]);
    assert.equal(item.images.length, 3);
    for (const url of archiveUrls) {
      assert.equal((await fetch(server.baseUrl + url)).status, 404, url);
      assert.equal((await admin(url)).status, 200, url);
    }
    const editedDraft = await (await admin(`/api/submissions/${item.id}`, 'PATCH', {note:'updated draft'})).json();
    assert.equal(editedDraft.images.length, 3);
    const approvedResponse = await admin(`/api/submissions/${item.id}/review`, 'PATCH', {reviewStatus:'approved'});
    assert.equal(approvedResponse.status, 200);
    const approved = await approvedResponse.json();
    const fid = approved.approvedFlowerId;
    for (const url of archiveUrls) assert.equal((await fetch(server.baseUrl + url)).status, 200, url);
    const initialFlower = await (await admin(`/api/flowers/${fid}`)).json();
    const removedImage = initialFlower.images[1];
    assert.equal((await admin(`/api/flowers/${fid}/images/${removedImage.id}`, 'DELETE')).status, 200);
    assert.equal((await fetch(server.baseUrl + removedImage.imageUrl)).status, 404);
    assert.equal((await admin(removedImage.imageUrl)).status, 200, 'archive still owns removed gallery image');
    const publicImage = await fetch(server.baseUrl + item.imageUrl);
    assert.equal(publicImage.status, 200);
    assert.match(publicImage.headers.get("cache-control"), /no-cache/);
    const etag = publicImage.headers.get("etag");
    assert.equal((await admin(`/api/flowers/${fid}`, 'PATCH', {name:'正式维护后的名称', lng:121.6})).status, 200);
    assert.equal((await admin(`/api/submissions/${item.id}`, 'PATCH', {name:'不可覆写'})).status, 400);
    await admin(`/api/submissions/${item.id}/review`, 'PATCH', {reviewStatus:'approved'});
    let flower = await (await admin(`/api/flowers/${fid}`)).json();
    assert.equal(flower.name, '正式维护后的名称');
    assert.equal(flower.lng,121.6);
    await admin(`/api/submissions/${item.id}/review`, 'PATCH', {reviewStatus:'rejected'});
    assert.equal((await fetch(server.baseUrl + `/api/flowers/${fid}`)).status,404);
    assert.equal((await fetch(server.baseUrl + '/api/flowers?includeDeleted=1')).status,401);
    assert.equal((await fetch(server.baseUrl + item.imageUrl)).status,404);
    assert.equal((await fetch(server.baseUrl + item.imageUrl, {headers:{"If-None-Match":etag}})).status,404);
    assert.equal((await admin(`/api/flowers/${fid}`)).status,200);
    const again=await (await admin(`/api/submissions/${item.id}/review`,'PATCH',{reviewStatus:'approved'})).json();
    assert.equal(again.approvedFlowerId,fid);
    flower=await (await admin(`/api/flowers/${fid}`)).json();
    assert.equal(flower.name,'正式维护后的名称');
    assert.equal(flower.images.length,2, 'reapproval must preserve formal gallery edits');
    assert.ok(!flower.images.some(image => image.imageUrl === removedImage.imageUrl));
    await admin(`/api/flowers/${fid}`,'DELETE');
    await admin(`/api/flowers/${fid}/permanent`,'DELETE');
    assert.equal((await admin(`/api/submissions/${item.id}`)).status,200);
    assert.equal((await admin(item.imageUrl)).status,200, 'archive retains its referenced image');
    assert.equal((await fetch(server.baseUrl + item.imageUrl)).status,404);
    assert.equal((await admin(`/api/submissions/${item.id}/review`,'PATCH',{reviewStatus:'approved'})).status,400);
    assert.equal((await admin(`/api/flowers/${fid}`)).status,404);
    for (const url of archiveUrls) {
      assert.equal((await fetch(server.baseUrl + url)).status, 404, url);
      assert.equal((await admin(url)).status, 200, url);
    }
    const archive=await (await admin(`/api/submissions/${item.id}`)).json();
    assert.equal(archive.approvedFlowerId,null);
  } finally { await stopServer(server); }
});

test('public resources are allowlisted and submissions are limited before upload', async () => {
  const server=await startServer({...protectedEnv,SUBMISSION_RATE_MAX:'1'});
  try {
    for (const route of ['/server/src/app.js','/server/package.json','/.git/config','/backups/example.db','/docs/MIDTERM_AUDIT_2026-10-23.md']) {
      assert.equal((await fetch(server.baseUrl+route)).status,404,route);
    }
    const html = await fs.readFile(path.join(serverDir, '..', 'SUDA-Blossom-Map.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*src="\.\/([^"]+)"/g)].map(match => '/' + match[1]);
    for (const route of ['/','/admin','/docs/PRIVACY_AND_SUBMISSION_POLICY.md',...scripts]) {
      assert.equal((await fetch(server.baseUrl+route)).status,200,route);
    }
    assert.equal((await postSubmission(server.baseUrl)).status,201);
    const response=await fetch(server.baseUrl+'/api/submissions',{method:'POST',headers:{'X-Forwarded-For':'203.0.113.1'}});
    assert.equal(response.status,429);
    assert.ok(response.headers.get('retry-after'));
    assert.equal((await fetch(server.baseUrl+'/api/flowers',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,401);
  } finally {await stopServer(server);}
});


test('multi-image upload accepts three display/thumbnail pairs and rejects excess without leftovers', async () => {
  const server = await startServer();
  try {
    const blob = await createImageBlob();
    const form = new FormData();
    for (let i=0; i<3; i++) {
      form.append('images',blob,`image-${i}.jpg`);
      form.append('thumbnails',blob,`thumb-${i}.jpg`);
    }
    for (const [key,value] of Object.entries({name:'pairs',type:'sakura',month:'3',lng:'121.5',lat:'31.3'})) form.append(key,value);
    const response=await fetch(server.baseUrl+'/api/submissions',{method:'POST',body:form});
    assert.equal(response.status,201);
    assert.equal((await response.json()).images.length,3);
    const before=(await fs.readdir(server.uploadsDir)).sort();
    const tooMany=await postSubmission(server.baseUrl,{__imageBlobs:[blob,blob,blob,blob]});
    assert.equal(tooMany.status,400);
    assert.deepEqual((await fs.readdir(server.uploadsDir)).sort(),before);
  } finally {await stopServer(server);}
});

test('login budgets resist username and forwarding-header rotation and revoke logout sessions',async()=>{
  const server=await startServer({...protectedEnv,ADMIN_LOGIN_IP_MAX_ATTEMPTS:'2',TRUSTED_PROXIES:''});
  try {
    const cookie=await login(server);
    const auth=route=>fetch(server.baseUrl+route,{headers:{Cookie:cookie}});
    assert.equal((await auth('/api/submissions')).status,200);
    await fetch(server.baseUrl+'/api/admin/logout',{method:'POST',headers:{Cookie:cookie}});
    assert.equal((await auth('/api/submissions')).status,401);
    for(let i=0;i<3;i++){
      const response=await fetch(server.baseUrl+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':`203.0.113.${i}`},body:JSON.stringify({username:`fake-${i}`,password:'wrong'})});
      assert.equal(response.status,i<2?401:429);if(i===2)assert.ok(response.headers.get('retry-after'));
    }
  } finally {await stopServer(server);}
});

test('trusted proxy addresses still share account and global login budgets',async()=>{
  for(const [overrides,usernameFor] of [
    [{ADMIN_LOGIN_MAX_ATTEMPTS:'2'},()=> 'operator'],
    [{ADMIN_LOGIN_MAX_ATTEMPTS:'99',ADMIN_LOGIN_GLOBAL_MAX_ATTEMPTS:'2'},i=>`user${i}`]
  ]) {
    const server=await startServer({...protectedEnv,TRUSTED_PROXIES:'127.0.0.1',ADMIN_LOGIN_IP_MAX_ATTEMPTS:'99',...overrides});
    try {
      for(let i=0;i<3;i++){
        const response=await fetch(server.baseUrl+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':`203.0.113.${i}`},body:JSON.stringify({username:usernameFor(i),password:'wrong'})});
        assert.equal(response.status,i<2?401:429);
      }
    } finally {await stopServer(server);}
  }
});

test('upload storage rejects before writing and aborted uploads release resources',async()=>{
  const limited=await startServer({UPLOAD_QUOTA_MB:'1'});
  try {assert.equal((await postSubmission(limited.baseUrl)).status,507);assert.deepEqual(await fs.readdir(limited.uploadsDir),[]);}
  finally {await stopServer(limited);}
  const server=await startServer({UPLOAD_MAX_CONCURRENT:'1',UPLOAD_TIMEOUT_MS:'1000'});
  try {
    const http=require('node:http');
    for(const abort of [true,false]) {
      await new Promise((resolve,reject)=>{
        const request=http.request(server.baseUrl+'/api/submissions',{method:'POST',headers:{'Content-Type':'multipart/form-data; boundary=unfinished'}},response=>{response.resume();response.on('end',resolve);});
        request.on('error',resolve);request.on('close',resolve);
        request.write('--unfinished\r\nContent-Disposition: form-data; name="images"; filename="test.jpg"\r\nContent-Type: image/jpeg\r\n\r\n');
        request.write(Buffer.alloc(16384));
        if(abort)setTimeout(()=>request.destroy(),50);
      });
      let clean=false;
      for(let attempt=0;attempt<40;attempt++) {if((await fs.readdir(server.uploadsDir)).length===0){clean=true;break;}await new Promise(resolve=>setTimeout(resolve,25));}
      assert.ok(clean,'partial upload must be removed');
    }
    assert.equal((await postSubmission(server.baseUrl)).status,201,'aborted uploads must release admission slots');
    const before=(await fs.readdir(server.uploadsDir)).sort();
    const broken=new Blob(['not an image'],{type:'image/jpeg'});
    assert.equal((await postSubmission(server.baseUrl,{__imageBlob:broken})).status,400);
    assert.deepEqual((await fs.readdir(server.uploadsDir)).sort(),before);
  } finally {await stopServer(server);}
});

test("v2 observation retries bind ownership and content and withdrawal is versioned", async () => {
  const server = await startServer({ SUBMISSION_RATE_MAX: "20" });
  try {
    const token = "a".repeat(32);
    const payload = {
      kind: "observation",
      clientRequestId: "b56d4db1-d9ab-4f45-834e-6ab5e8a2f989",
      receiptToken: token,
      consentVersion: "example-v1",
      months: [11],
      vantage: { lng: 121.51, lat: 31.30 },
      vantageSource: "manual-map",
      subject: { lng: 121.5101, lat: 31.3001 },
      flowerType: null
    };
    const root = server.baseUrl + "/api/v2/submissions";
    const image = await createImageBlob();
    function submit(changes = {}) {
      const form = new FormData();
      form.append("payload", JSON.stringify({ ...payload, ...changes }));
      form.append("images", image, "sample.jpg");
      return fetch(root, { method: "POST", body: form });
    }
    const responses = await Promise.all([submit(), submit()]);
    assert.deepEqual(responses.map(response => response.status).sort(), [200, 201]);
    const results = await Promise.all(responses.map(response => response.json()));
    assert.equal(results[0].id, results[1].id);
    assert.equal(results.filter(result => result.created).length, 1);
    assert.ok(results.every(result => !Object.hasOwn(result, "receiptToken")));
    const changed = await submit({ note: "Different content" });
    assert.equal(changed.status, 409);
    assert.equal((await changed.json()).error.code, "IDEMPOTENCY_CONFLICT");
    assert.equal((await submit({ receiptToken: "b".repeat(32) })).status, 404);

    const id = results[0].id;
    const authorization = { Authorization: `Bearer ${token}` };
    const receipt = await fetch(`${root}/${id}/receipt`, { headers: authorization });
    assert.equal(receipt.headers.get("cache-control"), "no-store");
    assert.equal((await receipt.json()).version, 0);
    assert.equal((await fetch(`${root}/${id}/receipt`)).status, 404);
    const withdraw = version => fetch(`${root}/${id}/withdraw`, {
      method: "POST",
      headers: { ...authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ version })
    });
    assert.equal((await withdraw(1)).status, 409);
    const withdrawn = await withdraw(0);
    assert.equal(withdrawn.status, 200);
    assert.equal((await withdrawn.json()).status, "deleted");
    assert.equal((await withdraw(0)).status, 409);
    const legacyRestore = await fetch(`${server.baseUrl}/api/submissions/${id}/review`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reviewStatus: "pending" })
    });
    assert.equal(legacyRestore.status, 400);
  } finally {
    await stopServer(server);
  }
});

test("v2 reports need no image, enforce target ownership and preserve replay under quota", async () => {
  const { randomUUID, randomBytes } = require("node:crypto");
  const server = await startServer({ SUBMISSION_RATE_MAX: "20", SUBMISSION_REPORT_DAILY_MAX: "1" });
  try {
    const publicFlowers = await (await fetch(server.baseUrl + "/api/flowers")).json();
    const targetFlowerId = publicFlowers.items[0].id;
    const root = server.baseUrl + "/api/v2/submissions";
    const credentials = () => ({
      clientRequestId: randomUUID(),
      receiptToken: randomBytes(16).toString("hex"),
      consentVersion: "example-v1"
    });
    function submit(payload) {
      const form = new FormData();
      form.append("payload", JSON.stringify(payload));
      return fetch(root, { method: "POST", body: form });
    }
    const correction = {
      ...credentials(), kind: "correction", targetFlowerId,
      proposedChanges: { name: "Corrected name", note: null }
    };
    const created = await submit(correction);
    assert.equal(created.status, 201, await created.clone().text());
    const first = await created.json();
    const replayed = await submit({ ...correction, proposedChanges: { note: null, name: "Corrected name" } });
    assert.equal(replayed.status, 200);
    assert.equal((await replayed.json()).id, first.id);
    const receipt = await fetch(`${root}/${first.id}/receipt`, {
      headers: { Authorization: `Bearer ${correction.receiptToken}` }
    });
    assert.equal((await receipt.json()).kind, "correction");
    const overQuota = await submit({ ...credentials(), kind: "removal", targetFlowerId, note: "Plant removed" });
    assert.equal(overQuota.status, 429);
    assert.ok(Number(overQuota.headers.get("retry-after")) > 0);
    const noOwner = await submit({ ...credentials(), kind: "removal", targetSubmissionId: first.id, note: "Remove" });
    assert.equal(noOwner.status, 404);
    const admin = server.baseUrl + "/api/v2/admin/submissions";
    const queue = await (await fetch(admin + "?status=pending&limit=1")).json();
    assert.equal(queue.items[0].id, first.id);
    const detail = await (await fetch(`${admin}/${first.id}`)).json();
    assert.deepEqual(detail.proposedChanges, correction.proposedChanges);
    const edit = version => fetch(`${admin}/${first.id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version, changes: { proposedChanges: { name: "Verified name" } } })
    });
    assert.equal((await edit(1)).status, 409);
    assert.equal((await edit(0)).status, 200);
    const approve = targetVersion => fetch(`${admin}/${first.id}/actions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "approve", version: 1, targetVersion, reasonCode: "verified" })
    });
    assert.equal((await approve(1)).status, 409);
    const race = await Promise.all([approve(0), approve(0)]);
    assert.deepEqual(race.map(response => response.status).sort(), [200, 409]);
    const flower = await (await fetch(server.baseUrl + "/api/flowers/" + targetFlowerId)).json();
    assert.equal(flower.name, "Verified name");
    const after = await (await fetch(`${admin}/${first.id}`)).json();
    assert.equal(after.status, "approved");
    assert.equal(after.version, 2);
    const eventsUrl = `${server.baseUrl}/api/v2/admin/review-events?targetType=submission&targetId=${first.id}`;
    const events = await (await fetch(eventsUrl)).json();
    assert.deepEqual(events.items.map(event => event.action), ["approve", "edit"]);
    assert.equal(events.items[0].changes.after.name, "Verified name");
  } finally {
    await stopServer(server);
  }
});

test("v2 observation publication exposes only public fields and reopening revokes media", async () => {
  const server = await startServer(protectedEnv);
  try {
    const cookie = await login(server);
    const root = server.baseUrl;
    const summaryBefore = await (await fetch(root + "/api/admin/dashboard/summary", { headers: { Cookie: cookie } })).json();
    const form = new FormData();
    form.append("payload", JSON.stringify({
      kind: "observation", clientRequestId: "b56d4db1-d9ab-4f45-834e-6ab5e8a2f989",
      receiptToken: "a".repeat(32), consentVersion: "example-v1", months: [11],
      vantage: { lng: 121.51, lat: 31.3 }, vantageSource: "manual-map",
      subject: { lng: 121.52, lat: 31.31 }
    }));
    form.append("images", await createImageBlob(), "sample.jpg");
    const created = await fetch(root + "/api/v2/submissions", { method: "POST", body: form });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const summaryAfterCreate = await (await fetch(root + "/api/admin/dashboard/summary", { headers: { Cookie: cookie } })).json();
    assert.equal(summaryAfterCreate.data.submissionsPending, summaryBefore.data.submissionsPending + 1, "dashboard pending count updates immediately after create");
    const admin = `${root}/api/v2/admin/submissions/${id}`;
    assert.equal((await fetch(admin)).status, 401);
    const privateDetail = await (await fetch(admin, { headers: { Cookie: cookie } })).json();
    const url = root + privateDetail.images[0].imageUrl;
    assert.equal((await fetch(url)).status, 404);

    const action = body => fetch(admin + "/actions", {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    const edit = async (version, changes) => {
      const response = await fetch(admin, {
        method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ version, changes })
      });
      assert.equal(response.status, 200, await response.clone().text());
      return response.json();
    };
    const vantage = { lng: 121.53, lat: 31.3 };
    const afterVantage = await edit(0, { vantage });
    assert.deepEqual(afterVantage.vantage, vantage);
    assert.deepEqual(afterVantage.subject, { lng: 121.52, lat: 31.31 });
    const subject = { lng: 121.54, lat: 31.31 };
    const afterSubject = await edit(afterVantage.version, { subject });
    assert.deepEqual(afterSubject.vantage, vantage);
    assert.deepEqual(afterSubject.subject, subject);
    const queue = await (await fetch(root + "/api/v2/admin/submissions?status=pending", { headers: { Cookie: cookie } })).json();
    assert.deepEqual(queue.items.find(item => item.id === id).subject, subject);
    const publishedSubject = { lng: 121.55, lat: 31.32 };
    assert.equal((await action({ action: "approve", publication: "create", version: afterSubject.version, subject: { lng: 181, lat: 0 } })).status, 400);
    const approved = await action({ action: "approve", publication: "create", version: afterSubject.version, subject: publishedSubject });
    assert.equal(approved.status, 200, await approved.clone().text());
    const { flowerId, version } = await approved.json();
    const summaryAfterApprove = await (await fetch(root + "/api/admin/dashboard/summary", { headers: { Cookie: cookie } })).json();
    assert.equal(summaryAfterApprove.data.submissionsPending, summaryBefore.data.submissionsPending, "dashboard pending count updates immediately after review");
    const approvedDetail = await (await fetch(admin, { headers: { Cookie: cookie } })).json();
    assert.deepEqual(approvedDetail.subject, publishedSubject);
    assert.deepEqual(approvedDetail.vantage, vantage);
    assert.equal(approvedDetail.nearbyFlowers.find(item => item.id === flowerId).distanceMeters, 0);
    const events = await (await fetch(`${root}/api/v2/admin/review-events?targetType=submission&targetId=${id}`, {
      headers: { Cookie: cookie }
    })).json();
    assert.deepEqual(events.items[0].changes, {
      related: { flowerId }, before: { subject }, after: { subject: publishedSubject }
    });
    const flower = await (await fetch(`${root}/api/v2/flowers/${flowerId}`)).json();
    assert.deepEqual({ lng: flower.lng, lat: flower.lat }, publishedSubject);
    assert.equal(flower.locationSource, "review-confirmed");
    assert.equal(root + flower.coverImage.url, url);
    const observationsUrl = `${root}/api/v2/flowers/${flowerId}/observations`;
    const { items } = await (await fetch(observationsUrl)).json();
    assert.equal(items.length, 1);
    assert.deepEqual(Object.keys(items[0]).sort(), ["bloomStatus", "flowerType", "id", "images", "name", "note", "observationDate"]);
    const featured = await fetch(admin, {
      method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ version, changes: { featured: true } })
    });
    assert.equal(featured.status, 200);
    const featuredFlower = await (await fetch(`${root}/api/v2/flowers/${flowerId}`)).json();
    assert.equal(featuredFlower.featuredVantagePoints[0].lng, vantage.lng);
    const adminFlower = await (await fetch(`${root}/api/v2/admin/flowers/${flowerId}`, { headers: { Cookie: cookie } })).json();
    assert.equal(adminFlower.version, 0);
    const image = await fetch(url);
    assert.equal(image.status, 200);
    assert.match(image.headers.get("cache-control"), /no-cache/);
    const etag = image.headers.get("etag");
    assert.equal((await action({ action: "reopenObservation", version: version + 1, targetVersion: 0 })).status, 200);
    assert.equal((await fetch(url, { headers: { "If-None-Match": etag } })).status, 404);
    assert.deepEqual((await (await fetch(observationsUrl)).json()).items, []);
    const stillVisible = await (await fetch(`${root}/api/v2/flowers/${flowerId}`)).json();
    assert.equal("submissionId" in stillVisible, false, "v2 public DTO must not expose legacy submission link fields");
    assert.equal("sourceKind" in stillVisible, false);
    assert.equal(stillVisible.coverImage, null);
    assert.deepEqual(stillVisible.featuredVantagePoints, []);

    const flowers = await (await fetch(root + "/api/flowers")).json();
    const other = flowers.items.find(item => item.id !== flowerId);
    const shared = await fetch(`${root}/api/flowers/${other.id}`, {
      method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ imageUrl: privateDetail.images[0].imageUrl })
    });
    assert.equal(shared.status, 200);
    assert.equal((await fetch(url)).status, 200, "remaining public reference keeps the image available");

    const blocked = await fetch(`${admin}/images/${privateDetail.images[0].id}/block`, {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ version: version + 2, reasonCode: "privacy" })
    });
    assert.equal(blocked.status, 200, await blocked.clone().text());
    assert.equal((await fetch(url)).status, 404, "asset block overrides shared public references");
    assert.equal((await fetch(root + privateDetail.images[0].cardUrl)).status, 404);
    assert.equal((await fetch(url, { headers: { Cookie: cookie } })).status, 200, "admin retains access for audit");
  } finally {
    await stopServer(server);
  }
});
