import { describe, it, expect } from 'vitest';
import { buildBatchExportPlan, generateScriptTextSummary } from '../src/utils/batchExportAudio';
import { TextSegment } from '../src/types';

describe('batchExportAudio', () => {
  const dummySegments: TextSegment[] = [
    {
      id: 'seg_1',
      text: 'こんにちは、世界！',
      outputPath: 'C:/temp/voice1.wav',
      speakerId: 0,
    },
    {
      id: 'seg_2',
      text: '未生成のテキストです',
      // no outputPath
    },
    {
      id: 'seg_3',
      text: 'ファイル名に不正な文字: <test>? *yes* あります',
      outputPath: 'C:/temp/voice3.wav',
      speakerId: 1,
    },
  ];

  it('builds export plan only for segments with outputPath', () => {
    const plan = buildBatchExportPlan(dummySegments);
    expect(plan).toHaveLength(2);
    expect(plan[0].targetFileName).toBe('001_こんにちは、世界！.wav');
    expect(plan[1].targetFileName).toContain('002_ファイル名に不正な文字');
    expect(plan[1].targetFileName).not.toContain('<');
    expect(plan[1].targetFileName).not.toContain('?');
  });

  it('adds prefix correctly', () => {
    const plan = buildBatchExportPlan(dummySegments, 'scene1');
    expect(plan[0].targetFileName).toBe('scene1_001_こんにちは、世界！.wav');
  });

  it('generates clean script text summary', () => {
    const plan = buildBatchExportPlan(dummySegments);
    const summary = generateScriptTextSummary(plan);
    expect(summary).toContain('001\t001_こんにちは、世界！.wav\t[話者ID: 0] こんにちは、世界！');
  });
});
