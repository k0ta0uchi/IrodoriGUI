import { describe, it, expect } from 'vitest';
import {
  stripOuterQuotes,
  wrapWithQuotes,
  stripQuotesFromSegments,
  wrapQuotesOnSegments,
} from '../src/utils/quoteNormalizer';
import { TextSegment } from '../src/types';

describe('quoteNormalizer utility', () => {
  it('strips outer Japanese brackets and quotes', () => {
    expect(stripOuterQuotes('「こんにちは」')).toBe('こんにちは');
    expect(stripOuterQuotes('『マスター、お疲れ様です』')).toBe('マスター、お疲れ様です');
    expect(stripOuterQuotes('“Hello World”')).toBe('Hello World');
    expect(stripOuterQuotes('「改行あり」\n')).toBe('改行あり\n');
  });

  it('leaves unquoted text unchanged when stripping', () => {
    expect(stripOuterQuotes('普通のセリフです。')).toBe('普通のセリフです。');
    expect(stripOuterQuotes('「途中に」括弧がある場合')).toBe('「途中に」括弧がある場合');
    expect(stripOuterQuotes('')).toBe('');
  });

  it('wraps unquoted text in brackets', () => {
    expect(wrapWithQuotes('こんにちは')).toBe('「こんにちは」');
    expect(wrapWithQuotes('「既に括弧あり」')).toBe('「既に括弧あり」');
    expect(wrapWithQuotes('『二重鍵括弧』')).toBe('『二重鍵括弧』');
    expect(wrapWithQuotes('改行あり\n')).toBe('「改行あり」\n');
  });

  it('processes segment arrays correctly', () => {
    const segments: TextSegment[] = [
      { id: '1', text: '「セリフ1」', status: 'idle' },
      { id: '2', text: '『セリフ2』', status: 'idle' },
      { id: '3', text: '素のセリフ', status: 'idle' },
    ];

    // Strip
    const stripped = stripQuotesFromSegments(segments);
    expect(stripped.modifiedCount).toBe(2);
    expect(stripped.updatedSegments[0].text).toBe('セリフ1');
    expect(stripped.updatedSegments[1].text).toBe('セリフ2');
    expect(stripped.updatedSegments[2].text).toBe('素のセリフ');

    // Wrap
    const wrapped = wrapQuotesOnSegments(stripped.updatedSegments);
    expect(wrapped.modifiedCount).toBe(3);
    expect(wrapped.updatedSegments[0].text).toBe('「セリフ1」');
    expect(wrapped.updatedSegments[1].text).toBe('「セリフ2」');
    expect(wrapped.updatedSegments[2].text).toBe('「素のセリフ」');
  });
});
