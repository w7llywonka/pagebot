// Public presets share the existing Responses client; credentials stay on the server.
export function configuredModels(env = {}) {
  const id = env.OPENAI_TERRA_MODEL || 'gpt-6.1-terra';
  const models = {
    terra_light: { id, label:'GPT-6.1 Terra Light', effort:'low', openai:true },
    terra_medium: { id, label:'GPT-6.1 Terra Medium', effort:'medium', openai:true },
  };
  if (env.OPENAI_API_KEY) {
    const luna = env.OPENAI_MODEL || 'gpt-6-luna';
    models.openai = {id:luna, label:luna === 'gpt-6-luna' ? 'GPT-6 Luna' : label(luna), openai:true};
  }
  if (env.OPENROUTER_API_KEY) {
    const router = env.OPENROUTER_MODEL || 'meta/muse-spark-1.3-contributor';
    models.openrouter = {id:router, label:env.OPENROUTER_MODEL ? label(router) : 'Muse Spark 1.3', openrouter:true};
  }
  return models;
}
export const migrateModelKey = key => key === 'haiku' ? 'terra_light' : key === 'sonnet' ? 'terra_medium' : key;
function label(id) {
  if (id.startsWith('gpt-')) return id.replace(/^gpt/,'GPT').replace(/-([a-z])/g,(_,c)=>' '+c.toUpperCase());
  return id.split('/').pop().split(/[-_]/).filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');
}
