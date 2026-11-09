const FORMATS = {
  audio: ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'],
  video: ['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'],
};

export function recorderType(kind, isSupported) {
  return FORMATS[kind]?.find(isSupported);
}

export function stopCaptureTracks(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}
