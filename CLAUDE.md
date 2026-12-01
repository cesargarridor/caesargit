# Normas de releases (CaesarGit)

- **Todo (Windows, Linux y macOS universal) se compila en GitHub Actions** al subir el tag `vX.Y.Z` (`node scripts/release.mjs "notas" [patch|minor|major]`).
  El `.dmg` sale sin firmar salvo que existan los secretos `APPLE_*` del repo.
- Antes de lanzar, pedir confirmación al usuario (publicar es una acción externa).
- Nunca poner a Claude como Co-Authored-By en commits ni PRs.
- Nunca subir un `.dmg` sin firma/notarizar (Gatekeeper avisaría): `scripts/mac-build.mjs` lo impide salvo `--unsigned`.
- Clave del actualizador en `~/.tauri/caesargit.key` (nunca versionada); secretos del repo: `TAURI_SIGNING_PRIVATE_KEY` y
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Credenciales de Apple en `~/.tauri/apple.env`.
- Repo público: `cesargarridor/caesargit` (el workflow usa `GITHUB_TOKEN`). Notas de cada versión en `release-notes/vX.Y.Z.md`.
