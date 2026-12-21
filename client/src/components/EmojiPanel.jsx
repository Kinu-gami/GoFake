import EmojiPicker, { EmojiStyle, SkinTonePickerLocation, SuggestionMode } from 'emoji-picker-react';

/** Loaded on first use. Native style means no emoji images are fetched from another company. */
export default function EmojiPanel({ onPick }) {
  return (
    <EmojiPicker
      onEmojiClick={(e) => onPick(e.emoji)}
      emojiStyle={EmojiStyle.NATIVE}
      suggestedEmojisMode={SuggestionMode.FREQUENT}
      skinTonePickerLocation={SkinTonePickerLocation.SEARCH}
      previewConfig={{ showPreview: false }}
      searchPlaceholder="Search emoji"
      autoFocusSearch={false}
      lazyLoadEmojis
      width="100%"
      height={360}
    />
  );
}
