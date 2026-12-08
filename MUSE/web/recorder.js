class MuseRecorder extends AudioWorkletProcessor {
  process(inputs) {
    const mono = inputs[0]?.[0];
    if (mono?.length) this.port.postMessage(mono.slice());
    return true;
  }
}
registerProcessor("muse-recorder", MuseRecorder);
