# Local fixture previews

Development-only harnesses. They render shipping feature components over in-memory synthetic data. The app entry (`../index.ts`) never imports this folder, so it is not part of the app bundle.

## Concerns

`concerns/` renders the real Concerns inbox, conversation, details and create screens over `concerns/backend.ts`. That backend is an in-memory stand-in for the concerns API, built from `concerns/fixtures.ts`.

- It has no network path. Writes such as messages, reactions, edits and read receipts change memory only and are lost on reload.
- The people, titles, messages and the voice note are fictional. There are no avatars.
- Screenshots taken from it are fixture-based evidence, not hosted data.

To run it, start Metro from a copy of the project whose `package.json` `main` is `preview/index.ts`, then open that server in the development client. Never commit that change. For example:

```sh
cp -R mobile/react-native /tmp/edra-preview && cd /tmp/edra-preview
node -e "const f='package.json',p=require('./'+f);p.main='preview/index.ts';require('fs').writeFileSync(f,JSON.stringify(p,null,2))"
npx expo start --dev-client --port 8083
```

`npm test` includes `preview/**/*.test.ts`. Those tests drive the real Concerns models through the fixture backend.
