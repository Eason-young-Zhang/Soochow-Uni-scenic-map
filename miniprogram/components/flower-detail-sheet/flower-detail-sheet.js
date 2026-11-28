Component({
  properties: {
    flower: {
      type: Object,
      value: null
    },
    collapsed: {
      type: Boolean,
      value: true
    },
    loading: {
      type: Boolean,
      value: false
    },
    themeColor: {
      type: String,
      value: "#a95d76"
    },
    themeStrongColor: {
      type: String,
      value: "#8b4760"
    },
    themeSoftColor: {
      type: String,
      value: "rgba(169,93,118,0.12)"
    }
  },

  methods: {
    toggle() {
      this.triggerEvent("toggle");
    },

    previewImage(event) {
      const index = Number(event.currentTarget.dataset.index) || 0;
      this.triggerEvent("preview", { index });
    }
  }
});
