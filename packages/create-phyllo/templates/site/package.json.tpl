{
  "name": "__NAME__",
  "private": true,
  "type": "module",
  "workspaces": ["themes/*"],
  "scripts": {
    "dev": "phyllo dev",
    "build": "phyllo build",
    "sync": "phyllo sync",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "phyllo": "__PHYLLO_VERSION__",
    "react": "^19.3.0",
    "react-dom": "^19.3.0",
    __THEME__: "__THEME_VERSION__"
  },
  "devDependencies": {
    "@phyllo/cli": "__PHYLLO_VERSION__",
    "@phyllo/core": "__PHYLLO_VERSION__",
    "@types/bun": "^1.5.0",
    "@types/react": "^19.2.0",
    "@types/react-dom": "^19.2.0",
    "typescript": "^6.0.3"
  },
  "devEngines": __DEV_ENGINES__
}
