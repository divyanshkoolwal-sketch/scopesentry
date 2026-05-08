#!/usr/bin/env node
// Run with: node retry-failed-jobs.js
// Retries all failed drift analysis jobs in BullMQ

const IORedis = require('ioredis')
const { Queue } = require('bullmq')

const redis = new IORedis('redis://localhost:6379', {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
})

const queue = new Queue('drift', { connection: redis })

async function main() {
  const failed = await queue.getFailed()
  console.log(`Found ${failed.length} failed jobs`)

  let retried = 0
  for (const job of failed) {
    try {
      await job.retry()
      retried++
      console.log(`Retried job ${job.id} (message: ${job.data?.text?.slice(0, 60)}...)`)
    } catch (err) {
      console.error(`Failed to retry job ${job.id}:`, err.message)
    }
  }

  console.log(`\nDone. Retried ${retried}/${failed.length} jobs.`)
  await redis.quit()
}

main().catch(console.error)
