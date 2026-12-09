import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { planCopy } from '../docs/plan-copy.js';
import { commercialConfig } from '../docs/assets/commercial-config.js';
import { offers, selectPlan, safeAccountUrl, accountOffer } from '../docs/assets/commercial-core.js';

const portal = 'https://auto-apply-billing.vsouzaeu.workers.dev/conta';

test('the public offers are monthly and 90-day account subscriptions', () => {
  assert.deepEqual(Object.keys(offers), ['monthly', 'quarterly_90']);
  assert.equal(offers.monthly.amount_cents, 1990);
  assert.equal(offers.monthly.frequency_months, 1);
  assert.equal(offers.quarterly_90.amount_cents, 3490);
  assert.equal(offers.quarterly_90.frequency_months, 3);
  assert.equal(offers.monthly.active_devices, 1);
  assert.equal(selectPlan('monthly'), 'monthly');
  assert.equal(selectPlan('quarterly_90'), 'quarterly_90');
  for (const value of ['30', '90', '__proto__', null]) assert.equal(selectPlan(value), 'monthly');
});

test('the legacy static billing remains disabled and points only to the canonical account portal', () => {
  assert.equal(commercialConfig.salesEnabled, false);
  assert.equal(commercialConfig.accountPortal, portal);
  assert.deepEqual(accountOffer(commercialConfig), [offers.monthly, offers.quarterly_90]);
  for (const url of [
    'http://auto-apply-billing.vsouzaeu.workers.dev/conta',
    'https://evil.test/conta',
    'https://auto-apply-billing.vsouzaeu.workers.dev/other',
    'https://user:pass@auto-apply-billing.vsouzaeu.workers.dev/conta',
    'javascript:alert(1)'
  ]) assert.equal(safeAccountUrl(url), false, url);
});

test('the plans page advertises both account subscriptions without legacy checkout', () => {
  const plans = readFileSync(new URL('../docs/planos.html', import.meta.url), 'utf8');
  assert.match(plans, /R\$ 19,90/);
  assert.match(plans, /auto-apply-billing\.vsouzaeu\.workers\.dev\/conta/);
  assert.match(plans, /R\$ 34,90/);
  assert.match(plans, /id="plan-quarterly"[^>]*>Plano de 90 dias\./);
  assert.match(plans, /name="description" content="[^"]*R\$ 19,90[^"]*R\$ 34,90/);
  assert.match(plans, /property="og:description" content="[^"]*R\$ 19,90[^"]*R\$ 34,90/);
  assert.doesNotMatch(plans, /R\$ 14,90|data-i18n="plan\.choose(?:30|90)"/);
  assert.match(plans, /href="\.\/#download" data-i18n="plan\.cta"/);
  assert.doesNotMatch(plans, /data-i18n="plan\.account"/);
  assert.match(plans, /data-i18n="plan\.billing\.status">A cobrança ainda está em validação/);
  for (const plan of [30, 90]) {
    assert.ok(plans.includes(`href="${portal}?plano=${plan}" data-i18n="plan.subscribe${plan}"`));
  }
  for (const name of ['index.html', 'planos.html', 'compatibilidade.html', 'termos.html', 'privacidade.html']) {
    const page = readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
    assert.ok(page.includes(`class="nav-login" href="${portal}"`), name);
  }
});

test('legacy purchase URLs safely transition to the account portal', () => {
  for (const name of ['comprar.html', 'checkout.html', 'pagamento.html', 'acesso.html']) {
    const page = readFileSync(new URL(`../docs/${name}`, import.meta.url), 'utf8');
    assert.match(page, /http-equiv="refresh"/);
    assert.match(page, /auto-apply-billing\.vsouzaeu\.workers\.dev\/conta/);
    assert.doesNotMatch(page, /DEMO-|CV-[A-F0-9]|plano=30|plano=90/);
  }
});

test('each plan lists its included features and only 90 days has Pulso Beta', () => {
  const plans = readFileSync(new URL('../docs/planos.html', import.meta.url), 'utf8');
  const [monthly, quarterly] = [...plans.matchAll(/<article class="offer-card[^"]*"[^>]*>[\s\S]*?<\/article>/g)].map(x => x[0]);
  assert.match(monthly, /Pulso Beta não incluído/);
  for (const plan of [monthly, quarterly]) {
    for (const feature of ['core','updates','device']) {
      assert.ok(plan.includes(`data-i18n="plan.benefit.${feature}"`));
    }
  }
  assert.doesNotMatch(monthly, /plan\.recommended/);
  assert.match(quarterly, /data-i18n="plan.recommended">Recomendado/);
  for (const plan of [monthly, quarterly]) assert.ok(plan.indexOf('</ul>') < plan.indexOf('class="subscribe-link"'));
  assert.match(quarterly, /Pulso <span>Beta<\/span>/);
  assert.match(quarterly, /Exclusivo do plano de 90 dias/);
  assert.doesNotMatch(quarterly, /em breve/i);
  assert.doesNotMatch(quarterly.match(/<li class="pulso-benefit">[\s\S]*?<\/li>/)[0], /href=/);
  for (const [lang, copy] of Object.entries(planCopy)) {
    assert.match(copy['plan.pulso.access'], /90/);
    assert.doesNotMatch(copy['plan.pulso.access'], /macOS|Windows/);
    assert.ok(copy['plan.pulso.body'], lang);
  }
});
