import assert from 'node:assert/strict';
import { test } from 'node:test';
import { configuredModels, migrateModelKey } from '../lib/models.js';
import { responseParams } from '../lib/openai.js';

test('Terra replaces Claude and public metadata contains no credentials', () => {
  const models=configuredModels({ANTHROPIC_API_KEY:'old-secret',OPENAI_API_KEY:'openai-secret'});
  assert.deepEqual(Object.keys(models),['terra_light','terra_medium','sol_medium','openai']);
  assert.deepEqual(models.sol_medium, { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol Medium', effort: 'medium', openai: true });
  assert.ok(Object.values(models).every(m=>!m.id.startsWith('claude')));
  assert.ok(!JSON.stringify(models).includes('secret'));
  assert.equal(migrateModelKey('haiku'),'terra_light');
  assert.equal(migrateModelKey('sonnet'),'terra_medium');
  assert.equal(migrateModelKey('openai'),'openai');
});

for(const [key,effort] of [['terra_light','low'],['terra_medium','medium']]) test(`${key} sends its actual reasoning preset through Responses`,()=>{
  const m=configuredModels()[key];
  const body=responseParams({model:m.id,system:'Help with the page.',messages:[{role:'user',content:'A question'}],max_tokens:1024,output_config:{effort:m.effort},tools:[{name:'web_search',max_uses:3},{type:'browser_toolset_20260801'}]});
  assert.equal(body.model,'gpt-6.1-terra');assert.equal(body.reasoning.effort,effort);
  assert.ok(body.tools.some(t=>t.type==='web_search'));assert.ok(body.tools.some(t=>t.name==='form_input'));
  assert.equal(body.store,false);
});

test('optional Luna and OpenRouter remain available and Terra overrides are shared by both presets',()=>{
  const m=configuredModels({OPENAI_TERRA_MODEL:'gpt-6.1-terra-custom',OPENAI_API_KEY:'x',OPENROUTER_API_KEY:'y'});
  assert.equal(m.terra_light.id,'gpt-6.1-terra-custom');assert.equal(m.terra_medium.id,m.terra_light.id);
  assert.equal(m.openai.id,'gpt-6-luna');assert.equal(m.openrouter.openrouter,true);
});

test('only the Muse Spark 1.3 Contributor ID has the high OpenRouter preset', () => {
  const id = 'meta/muse-spark-1.3-contributor';
  const env = { OPENAI_API_KEY: 'x', OPENROUTER_API_KEY: 'y', EFFORT: 'low' };
  const defaultModels = configuredModels(env);
  assert.equal(defaultModels.openrouter.id, id);
  assert.equal(defaultModels.openrouter.effort, 'high');
  assert.equal(defaultModels.openai.effort, undefined);
  assert.equal(configuredModels({ ...env, OPENROUTER_MODEL: id }).openrouter.effort, 'high');
  assert.equal(configuredModels({ ...env, OPENROUTER_MODEL: 'meta/muse-spark-1.3' }).openrouter.effort, undefined);
});
