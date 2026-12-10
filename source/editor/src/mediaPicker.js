export function openMediaLibrary({ title = "Select Image", buttonText = "Use Image", multiple = false, onSelect, onFallback }) {
  if (typeof window !== "undefined" && window.wp && window.wp.media) {
    const frame = window.wp.media({
      title,
      button: { text: buttonText },
      multiple: !!multiple,
      library: { type: "image" },
    });
    frame.on("select", () => {
      const selection = frame.state().get("selection");
      if (multiple) {
        onSelect(selection.map(item => formatAttachment(item.toJSON())));
      } else {
        const item = selection.first();
        if (item) onSelect(formatAttachment(item.toJSON()));
      }
    });
    frame.open();
    return true;
  }
  if (onFallback) {
    onFallback();
  }
  return false;
}

function formatAttachment(att) {
  const sizes = att.sizes || {};
  const url = (sizes.large && sizes.large.url) || (sizes.full && sizes.full.url) || att.url;
  const thumbUrl = (sizes.medium && sizes.medium.url) || (sizes.thumbnail && sizes.thumbnail.url) || url;
  return {
    id: att.id,
    url,
    thumbUrl,
    alt: att.alt || att.caption || att.title || "",
    title: att.title || "",
  };
}
