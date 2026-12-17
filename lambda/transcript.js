// Step Functions task: read the finished Amazon Transcribe output from S3,
// store it on the request and re-triage with Bedrock (or record the failure).
import { core, aws } from "./runtime.js";

export async function handler(input) {
  let text = null;
  if (!input.failed) text = aws.transcriptText(await aws.readText(input.outputKey)) || null;
  await core.applyTranscript(input.id, text);
  return { id: input.id, transcribed: !!text };
}
