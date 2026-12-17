// SQS intake queue → start one Step Functions transcription workflow per recording.
import { SFNClient, StartExecutionCommand } from "@aws-sdk/client-sfn";

const sfn = new SFNClient({});
export async function handler(event) {
  const failures = [];
  for (const record of event.Records) {
    try {
      const job = JSON.parse(record.body);
      await sfn.send(
        new StartExecutionCommand({
          stateMachineArn: process.env.STATE_MACHINE_ARN,
          name: job.job,
          input: record.body,
        }),
      );
    } catch (e) {
      if (e.name !== "ExecutionAlreadyExists") failures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures: failures };
}
