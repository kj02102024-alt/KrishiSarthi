import test from 'node:test';
import assert from 'node:assert/strict';
import { createSpeechController, speechLocale } from '../public/js/voiceInput.js';

class FakeRecognition {
  constructor() { FakeRecognition.instance = this; this.started = false; }
  start() { this.started = true; if (this.onstart) this.onstart(); }
  stop() { this.started = false; if (this.onend) this.onend(); }
}

test('speechLocale is language aware', () => {
  assert.equal(speechLocale('pb'), 'pa-IN');
  assert.equal(speechLocale('kn'), 'kn-IN');
  assert.equal(speechLocale('unknown'), 'en-IN');
});

test('speech controller tracks listening, interim text and final transcript', () => {
  const states = [];
  let finalText = '';
  const controller = createSpeechController({ recognitionFactory: () => new FakeRecognition(), language: 'hi', onState: state => states.push(state), onFinal: text => { finalText = text; } });
  controller.start();
  assert.equal(controller.isListening(), true);
  assert.equal(FakeRecognition.instance.lang, 'hi-IN');
  FakeRecognition.instance.onresult({ resultIndex: 0, results: [{ 0: { transcript: 'गेहूं' }, isFinal: false, length: 1 }, { 0: { transcript: 'बीस किलो' }, isFinal: true, length: 1 }] });
  assert.equal(controller.getTranscript(), 'गेहूं बीस किलो');
  assert.equal(finalText, 'बीस किलो');
  controller.stop();
  assert.equal(controller.isListening(), false);
  assert.ok(states.some(state => state.listening));
});

test('speech controller reports permission and unsupported errors honestly', () => {
  const errors = [];
  const controller = createSpeechController({ recognitionFactory: () => new FakeRecognition(), onError: error => errors.push(error) });
  controller.start();
  FakeRecognition.instance.onerror({ error: 'not-allowed' });
  assert.equal(errors[0].code, 'permission-denied');
  const unsupported = createSpeechController({ recognitionFactory: null, onError: error => errors.push(error) });
  unsupported.start();
  assert.equal(errors[1].code, 'unsupported');
});
