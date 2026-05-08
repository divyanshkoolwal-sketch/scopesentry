import { Queue } from "bullmq";
import { getBullMQRedis } from "./redis";

export interface DriftJobData {
  projectId: string;
  slackMessageTs: string;
  channelId: string;
  senderUserId: string;
  text: string;
}

let driftQueueInstance: Queue<DriftJobData> | null = null;

export function getDriftQueue(): Queue<DriftJobData> {
  if (!driftQueueInstance) {
    driftQueueInstance = new Queue<DriftJobData>("drift", {
      connection: getBullMQRedis(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 2000,
        },
        removeOnComplete: 100,
        removeOnFail: 50,
      },
    });
  }
  return driftQueueInstance;
}

