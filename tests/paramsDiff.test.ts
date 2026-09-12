import { describe, it, expect } from 'vitest';
import {
  DEFAULT_GENERATION_PARAMS,
  isParamModified,
  getModifiedParamKeys,
  resetSingleParam,
  formatDefaultValue,
} from '../src/utils/paramsDiff';
import { GenerationParams } from '../src/types';

describe('paramsDiff utility', () => {
  it('identifies whether a parameter has been modified', () => {
    const params: GenerationParams = {
      ...DEFAULT_GENERATION_PARAMS,
      num_steps: 30, // Default is 20
      cfg_scale_text: 3.0, // Same as default
    };

    expect(isParamModified('num_steps', params)).toBe(true);
    expect(isParamModified('cfg_scale_text', params)).toBe(false);
    expect(isParamModified('pad_start_ms', params)).toBe(false);
  });

  it('lists all modified parameter keys ignoring text and prompt', () => {
    const params: GenerationParams = {
      ...DEFAULT_GENERATION_PARAMS,
      text: 'テストテキスト',
      prompt: 'カスタムプロンプト',
      sway_coeff: -0.5, // Default is -1.0
      duration_scale: 1.2, // Default is 1.0
    };

    const modified = getModifiedParamKeys(params);
    expect(modified).toContain('sway_coeff');
    expect(modified).toContain('duration_scale');
    expect(modified).not.toContain('text');
    expect(modified).not.toContain('prompt');
    expect(modified.length).toBe(2);
  });

  it('resets a single parameter back to default', () => {
    const params: GenerationParams = {
      ...DEFAULT_GENERATION_PARAMS,
      num_steps: 50,
      duration_scale: 1.5,
    };

    const updated = resetSingleParam(params, 'num_steps');
    expect(updated.num_steps).toBe(DEFAULT_GENERATION_PARAMS.num_steps);
    expect(updated.duration_scale).toBe(1.5); // Remains changed
  });

  it('formats default value for tooltips', () => {
    expect(formatDefaultValue('num_steps')).toBe('20');
    expect(formatDefaultValue('compile_model')).toBe('OFF');
    expect(formatDefaultValue('preload_model_on_startup')).toBe('ON');
  });
});
