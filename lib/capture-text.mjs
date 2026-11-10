export function visibleCaptureText(caption) {
  const section = caption.match(/^[ \t]*(?:#+[ \t]*)?\*{0,2}Visible text[ \t]*:?\*{0,2}:?[ \t]*([\s\S]*?)(?=\n[ \t]*(?:#+[ \t]*)?\*{0,2}Scene\b|(?![\s\S]))/im);
  return section ? section[1].trim() : null;
}
