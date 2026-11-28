const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadSharedLayers() {
  const context = {
    console,
    navigator: {},
    File,
    Blob,
    window: {}
  };
  context.window = context;
  vm.createContext(context);
  const imagePipelineSource = fs.readFileSync(path.resolve(__dirname, "../../shared-image-upload.js"), "utf8");
  const skillsSource = fs.readFileSync(path.resolve(__dirname, "../../shared-submission-skills.js"), "utf8");
  const agentSource = fs.readFileSync(path.resolve(__dirname, "../../shared-submission-agent.js"), "utf8");
  vm.runInContext(imagePipelineSource, context);
  vm.runInContext(skillsSource, context);
  vm.runInContext(agentSource, context);
  return context;
}

class FakeFormData {
  constructor(values) {
    this.values = new Map(Object.entries(values));
  }

  get(key) {
    return this.values.get(key);
  }
}

test("SharedSubmissionSkills.normalizeSubmissionDraft validates and normalizes form data", () => {
  const context = loadSharedLayers();
  const result = context.SharedSubmissionSkills.normalizeSubmissionDraft({
    selectedTypes: ["other", "sakura"],
    typeLabelsMap: {
      other: "其它 / 不确定",
      sakura: "樱花"
    },
    name: " ",
    customType: " 紫藤 ",
    status: " 盛开 ",
    month: 4,
    locationText: " 相辉堂前 ",
    note: " 早晨拍摄 ",
    coords: {
      lng: "121.5",
      lat: "31.2",
      source: "manual-adjust"
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.value.displayName, "紫藤");
  assert.deepEqual(result.value.typeLabels, ["紫藤", "樱花"]);
  assert.equal(result.value.note, "投稿：早晨拍摄");
  assert.equal(result.value.coords.source, "manual-adjust");
});

test("SharedSubmissionAgent.buildSubmissionRequest reuses variants and builds payload", async () => {
  const context = loadSharedLayers();
  context.SharedImageUploadPipeline = {
    compressImageVariants: async () => ({
      displayFile: { name: "display.jpg" },
      thumbnailFile: { name: "thumbnail.jpg" },
      displayDataUrl: "data:image/jpeg;base64,aaa",
      thumbnailDataUrl: "data:image/jpeg;base64,bbb",
      displayBytes: 100,
      thumbnailBytes: 50
    })
  };

  const prepared = await context.SharedSubmissionAgent.buildSubmissionRequest({
    file: { name: "origin.jpg" },
    formData: new FakeFormData({
      name: "晚樱",
      customType: "",
      status: "盛开",
      month: "3",
      locationText: "光华楼前",
      note: "清晨"
    }),
    selectedTypes: ["sakura"],
    currentMonth: 4,
    typeLabelsMap: {
      sakura: "樱花"
    },
    coords: {
      lng: 120.6418,
      lat: 31.2991,
      source: "exif"
    }
  });

  assert.equal(prepared.payload.name, "晚樱");
  assert.equal(prepared.payload.period, "3 月 · 盛开");
  assert.equal(prepared.payload.locationSource, "exif");
  assert.deepEqual(JSON.parse(prepared.payload.flowerTags), ["樱花"]);
  assert.equal(prepared.draft.displayName, "晚樱");
});

test("SharedImageUploadPipeline.validateImageFile rejects unsupported files and oversize files", () => {
  const context = loadSharedLayers();

  const textFile = new File(["plain-text"], "note.txt", {
    type: "text/plain"
  });
  const unsupported = context.SharedImageUploadPipeline.validateImageFile(textFile);
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.code, "UNSUPPORTED_TYPE");

  const largeFile = new File([Buffer.alloc(11)], "large.jpg", {
    type: "image/jpeg"
  });
  const tooLarge = context.SharedImageUploadPipeline.validateImageFile(largeFile, {
    maxBytes: 10
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.code, "FILE_TOO_LARGE");
});

test("SharedSubmissionSkills.resolveLocation falls back to browser geolocation when EXIF is unavailable", async () => {
  const context = loadSharedLayers();
  context.navigator.geolocation = {
    getCurrentPosition(success) {
      success({
        coords: {
          longitude: 120.6418,
          latitude: 31.2991
        }
      });
    }
  };

  const file = new File(["fake-png"], "sample.png", {
    type: "image/png"
  });
  const coords = await context.SharedSubmissionSkills.resolveLocation({
    file,
    getFallbackCoordinates: () => ({ lng: 120, lat: 30 })
  });

  assert.equal(coords.source, "geolocation");
  assert.equal(coords.lng, 120.6418);
  assert.equal(coords.lat, 31.2991);
});

test("SharedSubmissionSkills.resolveLocation falls back to map center when browser geolocation fails", async () => {
  const context = loadSharedLayers();
  context.navigator.geolocation = {
    getCurrentPosition(success, reject) {
      reject(new Error("denied"));
    }
  };

  const file = new File(["fake-png"], "sample.png", {
    type: "image/png"
  });
  const coords = await context.SharedSubmissionSkills.resolveLocation({
    file,
    getFallbackCoordinates: () => ({ lng: 121.4, lat: 31.1 })
  });

  assert.equal(coords.source, "map-center");
  assert.equal(coords.lng, 121.4);
  assert.equal(coords.lat, 31.1);
});

test("SharedSubmissionAgent.inspectSelection returns coordinate source and compression estimates", async () => {
  const context = loadSharedLayers();
  context.SharedSubmissionSkills.resolveLocation = async () => ({
    lng: 120.6418,
    lat: 31.2991,
    source: "manual-map"
  });
  context.SharedImageUploadPipeline.compressImageVariants = async () => ({
    displayFile: { size: 300 },
    thumbnailFile: { size: 120 },
    displayBytes: 300,
    thumbnailBytes: 120,
    displayDataUrl: "data:image/jpeg;base64,a",
    thumbnailDataUrl: "data:image/jpeg;base64,b"
  });

  const result = await context.SharedSubmissionAgent.inspectSelection({
    file: new File(["fake"], "sample.jpg", { type: "image/jpeg" }),
    getFallbackCoordinates: () => ({ lng: 120, lat: 30 })
  });

  assert.equal(result.coords.source, "manual-map");
  assert.equal(result.compressedEstimate, 300);
  assert.equal(result.thumbnailEstimate, 120);
  assert.equal(result.confirmed, false);
});

test("SharedSubmissionAgent.inspectSelection prefers native app photo coordinates", async () => {
  const context = loadSharedLayers();
  context.SharedSubmissionSkills.resolveLocation = async () => {
    throw new Error("resolveLocation should not run when preferred coords are valid");
  };
  context.SharedImageUploadPipeline.compressImageVariants = async () => ({
    displayFile: { size: 300 },
    thumbnailFile: { size: 120 },
    displayBytes: 300,
    thumbnailBytes: 120,
    displayDataUrl: "data:image/jpeg;base64,a",
    thumbnailDataUrl: "data:image/jpeg;base64,b"
  });

  const result = await context.SharedSubmissionAgent.inspectSelection({
    file: new File(["fake"], "native-photo.jpg", { type: "image/jpeg" }),
    preferredCoords: {
      lng: 120.6418,
      lat: 31.2991,
      source: "native-photo-location"
    },
    getFallbackCoordinates: () => ({ lng: 120, lat: 30 })
  });

  assert.equal(result.coords.source, "native-photo-location");
  assert.equal(result.coords.lng, 120.6418);
  assert.equal(result.coords.lat, 31.2991);
  assert.equal(result.confirmed, false);
});

test("SharedSubmissionAgent.preparePreviewAsset returns fallback notice when no preview image is available", async () => {
  const context = loadSharedLayers();
  const result = await context.SharedSubmissionAgent.preparePreviewAsset({
    imageVariants: null,
    originalFile: new File(["fake-heic"], "sample.heic", { type: "image/heic" })
  });

  assert.equal(result.images.length, 0);
  assert.match(result.imageNotice, /HEIC/);
});
