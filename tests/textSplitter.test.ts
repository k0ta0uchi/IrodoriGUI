import { describe, it, expect } from 'vitest';
import { splitTextIntoSegments, stripIrodoriTags } from '../src/utils/textSplitter';

describe('textSplitter - splitTextIntoSegments', () => {
  it('handles empty strings', () => {
    expect(splitTextIntoSegments('')).toEqual([]);
    expect(splitTextIntoSegments('   ')).toEqual([]);
  });

  it('splits dialogue and narration appropriately', () => {
    const text = '「……一体、何の目的で……？」と彼女は尋ねた。';
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      '「……一体、何の目的で……？」',
      'と彼女は尋ねた。'
    ]);
  });

  it('preserves trailing emoji with preceding sentence', () => {
    const text = 'こんにちは！😊✨今日も頑張ろう！💪';
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      'こんにちは！😊✨',
      '今日も頑張ろう！💪'
    ]);
  });

  it('splits by newlines while preserving formatting', () => {
    const text = "第一幕のはじまりです。\n\n第二幕に進みます。";
    const result = splitTextIntoSegments(text);
    expect(result).toEqual([
      '第一幕のはじまりです。',
      '第二幕に進みます。'
    ]);
  });

  it('splits a long quoted speech at its sentence ends without adding characters', () => {
    const text =
      '「ですからもしもこの天の川がほんとうに川だと考えるなら、その一つ一つの小さな星はみんなその川のそこの砂や砂利の粒にもあたるわけです。またこれを巨きな乳の流れと考えるならもっと天の川とよく似ています。つまりその星はみな、乳のなかにまるで細かにうかんでいる脂油の球にもあたるのです。そんなら何がその川の水にあたるかと云いますと、それは真空という光をある速さで伝えるもので、太陽や地球もやっぱりそのなかに浮んでいるのです。つまりは私どもも天の川の水のなかに棲んでいるわけです。そしてその天の川の水のなかから四方を見ると、ちょうど水が深いほど青く見えるように、天の川の底の深く遠いところほど星がたくさん集って見えしたがって白くぼんやり見えるのです。この模型をごらんなさい。」';
    const result = splitTextIntoSegments(text);
    expect(result.length).toBeGreaterThan(3);
    expect(result.join('')).toBe(text);
    expect(result[0].startsWith('「ですから')).toBe(true);
    // The short last sentence is not left alone
    expect(result[result.length - 1]).not.toBe('この模型をごらんなさい。」');
    expect(result[result.length - 1].endsWith('この模型をごらんなさい。」')).toBe(true);
    for (const seg of result) {
      expect(seg.length).toBeGreaterThanOrEqual(25);
      expect(seg.length).toBeLessThanOrEqual(100);
    }
  });

  it('keeps a short quote and a long sentence without sentence ends whole', () => {
    expect(splitTextIntoSegments('「えっ？本当？それは困ったなあ。」')).toEqual(['「えっ？本当？それは困ったなあ。」']);
    const longOne = 'あ'.repeat(120) + '。';
    expect(splitTextIntoSegments(longOne)).toEqual([longOne]);
  });

  it('keeps Irodori-TTS v5 scoped and inline tags intact when pasting', () => {
    const sample =
      '<soft>[gentle, reassuring]でしょ？[soft inhalation]明日もお仕事なのに夜更かしなんかしちゃったら、支障が出ちゃうもんね。</soft>';
    expect(splitTextIntoSegments(sample)).toEqual([sample]);

    const whisperSample = '<whisper>これは秘密の話。誰にも言わないでね。</whisper>';
    expect(splitTextIntoSegments(whisperSample)).toEqual([whisperSample]);

    const narration =
      '[calm, measured narration]老人は、火のそばに腰を下ろすと、ゆっくりと語りはじめた。[pause][weary, breathy]「わしが若いころ、この森には、<emphasis>声を盗む鳥</emphasis>がおってな」';
    const segs = splitTextIntoSegments(narration);
    expect(segs.join('')).toBe(narration);
    for (const seg of segs) {
      expect(stripIrodoriTags(seg).trim().length).toBeGreaterThan(0);
    }
    expect(segs.some((s) => s.includes('<emphasis>声を盗む鳥</emphasis>'))).toBe(true);
  });
});
