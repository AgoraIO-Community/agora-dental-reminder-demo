import assert from 'node:assert/strict';
import {
  dentalSessionEvidence,
  EMPTY_INSPECTION,
  normalizeEvidenceScenario,
  latencySummary,
  normalizeSdkTurn,
  parseRawTurn,
  upsertTurn,
  validModuleMetric,
} from '../lib/inspection';
import { getScenarioPresentation } from '../lib/presentation';
import { getScenarioConfig } from '../lib/agent-config';

assert.equal(parseRawTurn({ object: 'message.metrics' }), null);
assert.equal(
  parseRawTurn({
    object: 'turn.finished',
    payload: { agent_id: 'agent', turn_id: 'bad' },
  }),
  null,
);
const zero = parseRawTurn({
  object: 'turn.finished',
  payload: {
    agent_id: 'agent',
    turn_id: 1,
    start: { start_at: 1760000000 },
    metrics: {
      e2e_latency_ms: 0,
      segmented_latency_ms: [
        { name: 'llm_ttft', latency: 0 },
        { name: 'tts_ttfb', latency: -1 },
      ],
    },
  },
})!;
assert.equal(zero.e2e, 0);
assert.equal(zero.segments.llm, 0);
assert.equal(zero.segments.tts, null);
assert.equal(zero.segments.asr, null);
assert.equal(zero.timestamp, 1760000000000);
const missing = normalizeSdkTurn({
  agentId: 'agent',
  turnId: 1,
  timestamp: 1760000000,
  e2eLatencyMs: 0,
  segmentedLatency: {
    algorithmProcessingMs: 0,
    asrTtlwMs: 0,
    llmTtftMs: 0,
    transportMs: 0,
    ttsTtfbMs: 0,
  },
});
assert.equal(
  missing.e2e,
  null,
  'A normalized SDK zero cannot prove a measurement was reported',
);
assert.equal(upsertTurn([zero], missing)[0].source, 'raw');
assert.equal(upsertTurn([missing], zero).length, 1);
assert.equal(upsertTurn([missing], zero)[0].e2e, 0);
assert.equal(latencySummary([missing]).count, 0);
assert.deepEqual(latencySummary([zero, { ...zero, turnId: 2, e2e: 100 }]), {
  count: 2,
  median: 50,
  p95: 100,
});
assert.equal(
  validModuleMetric({
    type: 'llm',
    name: 'ttft',
    value: Number.NaN,
    timestamp: 0,
  }),
  null,
);
assert.equal(
  validModuleMetric({
    type: 'llm',
    name: 'ttft',
    value: 0,
    timestamp: 1760000000,
  })?.timestamp,
  1760000000000,
);
let window = [zero];
for (let id = 2; id <= 80; id++)
  window = upsertTurn(window, { ...zero, turnId: id });
assert.equal(window.length, 50);
assert.equal(window[0].turnId, 31);
const scenario = getScenarioPresentation();
assert.equal(scenario.id, getScenarioConfig().id);
assert.equal(scenario.id, '07-event-confirmation');
assert.equal(scenario.startLabel, 'Start browser reminder');
assert.equal(scenario.developer.createCommand, 'npx agora-dental-reminder-demo@latest my-app\ncd my-app');
assert.match(scenario.developer.assistantPrompt, /agora init my-app --recipe agora-dental-reminder-demo /);

const legacy = { schemaVersion: 1, scenario: '07-event-confirmation', ...EMPTY_INSPECTION };
const oldFile = JSON.stringify(legacy);
const saved = JSON.parse(oldFile);
assert.equal(normalizeEvidenceScenario(saved.scenario), 'dental-reminder');
assert.equal(JSON.stringify(saved), oldFile);
assert.equal(normalizeEvidenceScenario('another-demo'), 'another-demo');
for (const id of [legacy.scenario, 'dental-reminder']) {
  const { data, filename } = dentalSessionEvidence(id, { ...legacy, turns: [zero] }, 'helpful');
  const exported = JSON.parse(JSON.stringify(data));
  assert.equal(filename, 'dental-reminder-session.json');
  assert.equal(exported.scenario, 'dental-reminder');
  assert.equal(normalizeEvidenceScenario(exported.scenario), normalizeEvidenceScenario(saved.scenario));
  assert.equal(exported.schemaVersion, legacy.schemaVersion);
  assert.equal(exported.outcomeSource, 'user-confirmed');
  assert.deepEqual(exported.turns, [zero]);
}
assert.equal(getScenarioPresentation().id, legacy.scenario);
assert.ok(
  scenario.summary && scenario.startLabel && scenario.outcomes.length > 0,
);
assert.ok(
  !scenario.developer.runCommand.includes('--recipe '),
  'A scenario must not advertise an unregistered CLI recipe',
);
console.log(
  'Inspector measurements, bounded history and scenario presentation checks passed',
);
