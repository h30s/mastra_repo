/**
 * Minimal reproduction for evented vs default workflow engine:
 * parallel step with two branches that both call suspend() on first run.
 *
 * Expected (matches shared test "resumeParallelMulti"):
 * - After start: status === 'suspended'
 * - After first resume (one branch): status === 'suspended' (other branch still waiting)
 * - After second resume: status === 'success' with both step outputs
 */
import { Mastra } from '@mastra/core/mastra';
import { InMemoryStore } from '@mastra/core/storage';
import { createStep, createWorkflow } from '@mastra/core/workflows';
import { z } from 'zod';

const WORKFLOW_ID = 'multi-suspend-parallel-workflow';

function buildWorkflow() {
  let step1ResumeCount = 0;
  let step2ResumeCount = 0;

  const step1Action = async ({ inputData, suspend, resumeData }: any) => {
    step1ResumeCount++;
    if (step1ResumeCount < 2 && !resumeData) {
      await suspend({});
      return { result: 0 };
    }
    const increment = resumeData?.increment ?? 0;
    return { result: inputData.value + increment };
  };

  const step2Action = async ({ inputData, suspend, resumeData }: any) => {
    step2ResumeCount++;
    if (step2ResumeCount < 2 && !resumeData) {
      await suspend({});
      return { result: 0 };
    }
    const multiplier = resumeData?.multiplier ?? 1;
    return { result: inputData.value * multiplier };
  };

  const step1 = createStep({
    id: 'multi-resume-step-1',
    inputSchema: z.object({ value: z.number() }),
    outputSchema: z.object({ result: z.number() }),
    resumeSchema: z.object({ increment: z.number() }),
    execute: step1Action,
  });

  const step2 = createStep({
    id: 'multi-resume-step-2',
    inputSchema: z.object({ value: z.number() }),
    outputSchema: z.object({ result: z.number() }),
    resumeSchema: z.object({ multiplier: z.number() }),
    execute: step2Action,
  });

  const workflow = createWorkflow({
    id: WORKFLOW_ID,
    inputSchema: z.object({ value: z.number() }),
    outputSchema: z.object({
      'multi-resume-step-1': z.object({ result: z.number() }),
      'multi-resume-step-2': z.object({ result: z.number() }),
    }),
  });

  workflow.parallel([step1, step2]).commit();
  return workflow;
}

function parseEngine(): 'default' | 'evented' {
  const arg = process.argv.find(a => a.startsWith('--engine='));
  const v = arg?.split('=')[1]?.toLowerCase();
  if (v === 'default' || v === 'evented') return v;
  return 'evented';
}

async function main() {
  const engine = parseEngine();
  const workflow = buildWorkflow();
  const runId = `repro-${Date.now()}`;

  const mastra = new Mastra({
    workflows: { [workflow.id]: workflow },
    storage: new InMemoryStore(),
  });

  const useEvented = engine === 'evented';
  if (useEvented) {
    await mastra.startEventEngine();
  }

  try {
    const run = await workflow.createRun({ runId });

    console.log(`\n=== Engine: ${engine} ===\n`);

    // Start — both parallel branches suspend
    const streamResult = run.stream({ inputData: { value: 10 } });
    for await (const _ of streamResult.fullStream) {
      /* drain */
    }
    const startResult = await streamResult.result;
    console.log('1) After start:', JSON.stringify(startResult, null, 2));
    if (startResult.status !== 'suspended') {
      console.error('\n[UNEXPECTED] Expected status "suspended" after start.');
    }

    // Resume branch 1 — should still be suspended until branch 2 resumes
    const resume1 = await run.resume({
      resumeData: { increment: 5 },
      step: 'multi-resume-step-1',
    } as any);
    console.log('2) After resume step 1:', JSON.stringify(resume1, null, 2));
    if (resume1.status !== 'suspended') {
      console.error('\n[UNEXPECTED] Expected status "suspended" after first resume (other branch still suspended).');
    }

    // Resume branch 2 — workflow completes
    const resume2 = await run.resume({
      resumeData: { multiplier: 3 },
      step: 'multi-resume-step-2',
    } as any);
    console.log('3) After resume step 2:', JSON.stringify(resume2, null, 2));

    if (resume2.status === 'success') {
      const r = resume2.result as Record<string, { result: number }>;
      const ok =
        r['multi-resume-step-1']?.result === 15 && r['multi-resume-step-2']?.result === 30;
      if (ok) {
        console.log('\n[OK] Final result matches expected { 15, 30 }.');
      } else {
        console.error('\n[UNEXPECTED] Final numeric results:', r);
      }
    }
  } finally {
    if (useEvented) {
      await mastra.stopEventEngine();
    }
  }
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
