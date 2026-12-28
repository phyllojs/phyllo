{
  "name": "__NAME__",
  "version": "0.1.0",
  "type": "module",
  "exports": "./src/index.tsx",
  "files": ["src"],
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "peerDependencies": {
    "phyllo": "__PHYLLO_VERSION__",
    "react": "^19.3.0"
  },
  "devDependencies": {
    "@types/bun": "^1.5.0",
    "@types/react": "^19.2.0",
    "typescript": "^6.0.3"
  },
  "devEngines": __DEV_ENGINES__
}
