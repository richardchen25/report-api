const { inngest } = require('./inngest');
const { reports } = require('./store');

const sayHello = inngest.createFunction(
  { id: 'say-hello', triggers: { event: 'test/hello' } },
  async ({ step }) => {
    await step.sleep('wait-a-bit', '5s');
    return 'Hello from the background!';
  }
);

const makeReport = inngest.createFunction(
  { id: 'make-report', retries: 2, triggers: { event: 'report/requested' } },
  async ({ event, step }) => {
    const { id, topic } = event.data;

    await step.sleep('do-the-slow-work', '8s');

    await step.run('build-report', async () => {
      if (topic === 'fail') {
        throw new Error('The report oven is broken!');
      }

      const report = {
        id,
        topic,
        status: 'done',
        result: `Report about ${topic}: 42 things found.`,
        finished_at: new Date().toISOString()
      };
      reports.set(id, report);
      return report;
    });
  }
);

module.exports = { functions: [sayHello, makeReport] };
