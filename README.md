# WinterRescue

A local training simulator for winter relief coordinators. North Valley, the map, weather, teams and incidents are fictional. Use synthetic data only. This app cannot contact emergency services.

## Run locally

Use Node.js 22.12+ and npm. Run `npm ci` once, then `npm run dev`. Visit http://127.0.0.1:5173 in two tabs. The server binds to loopback. No cloud account is required.

1. Choose **New request**, enter “Stranded family”, select Pine Ridge and enter four people. Optionally attach a JPEG, PNG, WebP or common audio recording up to 3 MB.
2. Open the request in the second tab. Review the proposed urgency and resource type. Compare available teams by simulated straight-line distance and capacity.
3. Assign the team. Open **Requests**, select the assigned incident and mark it resolved. Check the bell and download the updated situation report from **Reports**.

The Node server stores changes and attachments in plaintext in the ignored .local/state.json. Stop the server and move that file aside to reseed the demo. Server-sent events refresh connected tabs. Each assignment reserves a whole team. Resolution releases it and deducts used shelter places or supply kits. One team must cover the entire request. The demo has no road routing or multi-team optimization.

## Optional Amazon Bedrock

By default, simple keywords suggest urgency and resource type. To use Bedrock, configure local AWS credentials through the SDK credential chain, select a region and a Converse-compatible model with invocation access, then run the following with your own values.

```sh
AWS_REGION=your-region BEDROCK_MODEL_ID=your-model-id npm run dev
```

This sends titles and descriptions to AWS and may incur charges. Attachments stay local for manual review. Invalid or unavailable model responses fall back to keywords. The review dialog identifies the source. Only a coordinator action assigns a team. Cloud inference has not been tested against a live account.

## Verification

- `npm test` checks matching, validation, manual overrides, concurrent assignment conflicts and inventory changes.
- `npm run smoke` uses installed Google Chrome, a temporary local store and port 5184 to test desktop and phone layouts, cross-tab changes, report updates and restart persistence. Screenshots go to .local/.
- `npm run build` builds the frontend. The backend is required for API requests and events.

## Boundaries and next steps

This single-process simulator has no sign-in, real weather feed, external notifications, automatic transcription, image analysis or production AWS deployment. The profile is illustrative. Do not expose it publicly or enter real incident data. Prioritize authentication, access controls and durable transactional storage before any shared trial.

Original code uses the MIT license. The UI uses Lucide icons and DM Sans. ChatGPT and Codex assisted with planning, implementation and testing.
