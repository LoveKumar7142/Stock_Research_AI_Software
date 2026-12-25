import tseslint from "typescript-eslint";
export default [{ignores:["**/dist/**","**/node_modules/**","**/var/**"]},...tseslint.configs.recommended,{files:["**/*.{ts,tsx}"],rules:{"@typescript-eslint/no-explicit-any":"off","@typescript-eslint/no-unused-vars":["warn",{argsIgnorePattern:"^_",varsIgnorePattern:"^_"}]}}];
