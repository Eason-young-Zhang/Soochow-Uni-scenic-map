Component({
  properties: {
    months: {
      type: Array,
      value: []
    },
    currentMonth: {
      type: Number,
      value: 1
    },
    resultCount: {
      type: Number,
      value: 0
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
    handleSliderChange(event) {
      const month = Number(event.detail && event.detail.value);
      if (!Number.isInteger(month)) return;
      this.triggerEvent("change", { month });
    }
  }
});
