import { app } from './app';
import { runCron } from './cron';

export default {
  fetch: app.fetch,
  scheduled: (controller, env, ctx) => ctx.waitUntil(runCron(env, controller.scheduledTime)),
} satisfies ExportedHandler<Env>;
