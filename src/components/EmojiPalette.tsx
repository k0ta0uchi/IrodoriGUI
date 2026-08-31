import React from 'react';

interface EmojiPaletteProps {
  onInsertEmoji: (emoji: string) => void;
}

const EMOJIS = [
  '😊', '😃', '😄', '😆', '🤣', '😭', '🥺', '😡', 
  '😮', '😲', '😴', '😌', '🤔', '😍', '💖', '✨',
  '🎉', '🔥', '🎵', '🎶', '👏', '🙏', '💡', '💬'
];

export const EmojiPalette: React.FC<EmojiPaletteProps> = ({ onInsertEmoji }) => {
  return (
    <div className="emoji-palette">
      {EMOJIS.map((emoji, i) => (
        <button
          key={i}
          type="button"
          className="emoji-btn"
          onClick={() => onInsertEmoji(emoji)}
          title={`絵文字スタイル "${emoji}" を挿入`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
};
