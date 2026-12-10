import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import postcss from 'postcss';

const css = readFileSync(new URL('../app/mobile-polish.css', import.meta.url), 'utf8');
const sheet = postcss.parse(css);
const layout = readFileSync(new URL('../app/layout.tsx', import.meta.url), 'utf8');

test('mobile polish is loaded after base and map styles', () => {
  assert.ok(layout.indexOf('"./mobile-polish.css"') > layout.indexOf('"leaflet/dist/leaflet.css"'));
  assert.ok(layout.indexOf('"./mobile-polish.css"') > layout.indexOf('"./globals.css"'));
});

test('every mobile rule stays scoped to a narrow viewport', () => {
  sheet.walkRules(rule => {
    let node = rule.parent;
    while (node && !(node.type === 'atrule' && node.name === 'media' && /max-width:\s*(680|359|900)px/.test(node.params))) node = node.parent;
    assert.ok(node, `${rule.selector} must not alter the desktop layout`);
  });
});

test('campus and view rails share a text-size-aware height', () => {
  const rules = [];
  sheet.walkRules(rule => { if (rule.selector.includes('.campus-switcher')) rules.push(rule); });
  assert.ok(rules.some(rule => rule.selector.includes('.view-switcher') && rule.nodes.some(node => node.prop === 'height' && node.value === 'var(--mobile-rail-height)')));
  assert.match(css, /--mobile-rail-height:\s*max\(52px,/);
});

test('mobile polish reuses the motion system without continuous animation', () => {
  sheet.walkDecls(declaration => {
    assert.notEqual(declaration.prop, 'animation');
    assert.notEqual(declaration.prop, 'transition');
    assert.notEqual(declaration.prop, 'will-change');
  });
});

test('primary controls, map content and wheel result remain exposed', () => {
  const requiredSelectors = ['.recommendation-actions .save-food', '.spin-button', '.notes-list-toggle', '.dining-map-popup', '.spin-choice-remark'];
  for (const selector of requiredSelectors) {
    let found = false;
    sheet.walkRules(rule => {
      if (rule.selector !== selector) return;
      found = true;
      for (const declaration of rule.nodes) {
        assert.ok(!(declaration.prop === 'display' && declaration.value === 'none'));
        assert.ok(!(declaration.prop === 'visibility' && declaration.value === 'hidden'));
      }
    });
    assert.ok(found, `missing ${selector}`);
  }
});
