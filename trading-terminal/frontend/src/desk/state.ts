import { configureStore, createSlice } from "@reduxjs/toolkit";

const ui = createSlice({
  name: "ui",
  initialState: { dark: localStorage.getItem("delta-theme") === "dark", collapsed: false },
  reducers: {
    theme: (s) => {
      s.dark = !s.dark;
      localStorage.setItem("delta-theme", s.dark ? "dark" : "light");
    },
    sidebar: (s) => {
      s.collapsed = !s.collapsed;
    },
  },
});
export const store = configureStore({ reducer: ui.reducer });
export const { theme, sidebar } = ui.actions;
