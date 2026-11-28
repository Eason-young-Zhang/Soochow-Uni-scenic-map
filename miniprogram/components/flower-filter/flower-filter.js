Component({
  properties: {
    types: {
      type: Array,
      value: []
    },
    selectedTypes: {
      type: Array,
      value: []
    },
    collapsed: {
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
    themePanelColor: {
      type: String,
      value: "rgba(255,252,248,0.94)"
    },
    themeSoftColor: {
      type: String,
      value: "rgba(169,93,118,0.12)"
    }
  },

  methods: {
    toggleCollapsed() {
      this.triggerEvent("toggle");
    },

    toggleType(event) {
      const key = event.currentTarget.dataset.key;
      if (!key) return;
      const selected = new Set(this.properties.selectedTypes || []);
      if (selected.has(key)) {
        selected.delete(key);
      } else {
        selected.add(key);
      }
      this.triggerEvent("change", {
        selectedTypes: Array.from(selected)
      });
    },

    selectAll() {
      this.triggerEvent("change", {
        selectedTypes: (this.properties.types || []).map((item) => item.typeKey).filter(Boolean)
      });
    },

    clearAll() {
      this.triggerEvent("change", {
        selectedTypes: []
      });
    }
  }
});
