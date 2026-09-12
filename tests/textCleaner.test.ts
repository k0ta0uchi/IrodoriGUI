import { describe, it, expect } from 'vitest';
import { cleanScriptText } from '../src/utils/textCleaner';

describe('textCleaner - cleanScriptText', () => {
  it('normalizes full-width alphanumeric to half-width', () => {
    const raw = 'ＴＴＳエンジンで１２３４５６個の音声を生成！';
    const cleaned = cleanScriptText(raw);
    expect(cleaned).toBe('TTSエンジンで123456個の音声を生成！');
  });

  it('collapses multiple exclamation and question marks', () => {
    const raw = '本当ですか！？！？すごい！！！！';
    const cleaned = cleanScriptText(raw);
    expect(cleaned).toContain('すごい！');
  });

  it('normalizes excessive dots to ellipses', () => {
    const raw = 'あの……それって……本当なのかな......';
    const cleaned = cleanScriptText(raw);
    expect(cleaned).toBe('あの…それって…本当なのかな…');
  });

  it('cleans excessive whitespace and trim', () => {
    const raw = '  こんにちは　　世界！   ';
    const cleaned = cleanScriptText(raw);
    expect(cleaned).toBe('こんにちは 世界！');
  });

  it('handles empty string gracefully', () => {
    expect(cleanScriptText('')).toBe('');
  });
});
