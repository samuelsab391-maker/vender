// Função serverless da Vercel: toda a API (/api/*) e as imagens (/files/*) passam por aqui.
import { createApp } from '../server/src/app.js';

export default createApp();
