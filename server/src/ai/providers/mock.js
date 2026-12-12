import { hashEmbed } from '../embedding-mock.js';
import { mockAnswerJson, mockCommentText } from '../mock-answer.js';

export function createMockProvider() {
  return {
    name: 'mock', model: 'mock-offline', embeddingModel: 'mock-hash', dims: 256, minScore: 0.12,
    async embed(texts) { return texts.map((t) => hashEmbed(t, 256)); },
    async generate({ prompt, json }) { return json ? mockAnswerJson(prompt) : mockCommentText(prompt); },
  };
}
