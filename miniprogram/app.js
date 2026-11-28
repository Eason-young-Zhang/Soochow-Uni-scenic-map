const env = require("./config/env");

App({
  globalData: {
    env
  },

  onLaunch() {
    if (env.USE_CLOUD_CONTAINER && wx.cloud) {
      wx.cloud.init({
        env: env.CLOUD_ENV_ID || undefined,
        traceUser: true
      });
    }
  }
});
