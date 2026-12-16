const LOCALES = { en: 'en-IN', hi: 'hi-IN', pb: 'pa-IN', pa: 'pa-IN', mr: 'mr-IN', gu: 'gu-IN', bn: 'bn-IN', te: 'te-IN', ta: 'ta-IN', kn: 'kn-IN' };

export function speechLocale(language) {
  const key = String(language || 'en').toLowerCase();
  return LOCALES[key] || (key.includes('-') ? key : 'en-IN');
}

export function createSpeechController({ recognitionFactory, language = 'en', onState = () => {}, onFinal = () => {}, onError = () => {} } = {}) {
  let recognition = null;
  let listening = false;
  let finalTranscript = '';
  let interimTranscript = '';
  let currentTranscript = '';

  const emit = () => onState({ listening, transcript: currentTranscript });
  const fail = (code, message) => onError({ code, message });

  function start() {
    if (listening) return true;
    const Factory = recognitionFactory ?? (globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
    if (!Factory) {
      fail('unsupported', 'Voice recognition is not supported in this browser. You can continue by typing.');
      return false;
    }
    finalTranscript = '';
    interimTranscript = '';
    currentTranscript = '';
    recognition = Factory();
    recognition.lang = speechLocale(language);
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => { listening = true; emit(); };
    recognition.onresult = event => {
      interimTranscript = '';
      currentTranscript = finalTranscript;
      for (let index = event.resultIndex || 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result[0]?.transcript || '';
        if (result.isFinal) {
          finalTranscript = `${finalTranscript} ${transcript}`.trim();
          onFinal(transcript, finalTranscript);
        } else {
          interimTranscript = `${interimTranscript} ${transcript}`.trim();
        }
        currentTranscript = `${currentTranscript} ${transcript}`.trim();
      }
      emit();
    };
    recognition.onerror = event => {
      listening = false;
      const code = ['not-allowed', 'service-not-allowed'].includes(event.error) ? 'permission-denied' : event.error || 'recognition-failed';
      const messages = {
        'permission-denied': 'Microphone permission was denied. Allow access in browser settings or type instead.',
        'no-speech': 'No speech was detected. Try again or type instead.',
        'audio-capture': 'No working microphone was found. You can continue by typing.',
        'network': 'The speech service is unavailable. Check your connection or type instead.',
      };
      fail(code, messages[code] || 'Voice recognition failed. Try again or type instead.');
      emit();
    };
    recognition.onend = () => { listening = false; emit(); };
    try {
      recognition.start();
      return true;
    } catch (error) {
      listening = false;
      fail('start-failed', error?.message || 'Voice recognition could not start. Type instead.');
      emit();
      return false;
    }
  }

  function stop() {
    if (recognition && listening) recognition.stop();
    listening = false;
    emit();
  }

  return {
    start,
    stop,
    isListening: () => listening,
    getTranscript: () => currentTranscript || [finalTranscript, interimTranscript].filter(Boolean).join(' ').trim(),
    setLanguage(nextLanguage) { language = nextLanguage; },
  };
}
