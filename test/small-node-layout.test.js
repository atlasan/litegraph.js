import { jest } from '@jest/globals';
import { LGraphCanvas } from '../src/lgraphcanvas.js';

const canvas = () => Object.assign(Object.create(LGraphCanvas.prototype), {
    node_content_min_width: 100, node_content_reveal: 'hover', node_bound_widgets: true,
});
test('small content reveals on hover, with selection configurable', () => {
    const c = canvas();
    const node = { size: [50, 30], is_selected: true };
    expect(c.nodeContentVisible(node)).toBe(false);
    node.mouseOver = true;
    expect(c.nodeContentVisible(node)).toBe(true);
    c.node_content_reveal = 'selected';
    node.mouseOver = false;
    expect(c.nodeContentVisible(node)).toBe(true);
    c.node_content_min_width = 0;
    node.is_selected = false;
    expect(c.nodeContentVisible(node)).toBe(true);
});
test('widget bounds reject negative widths and rows beyond the body', () => {
    const c = canvas(), node = { size: [100, 30] };
    expect(c.nodeWidgetFits(node, 100, 2, 20)).toBe(true);
    expect(c.nodeWidgetFits(node, 40, 2, 20)).toBe(false);
    expect(c.nodeWidgetFits(node, 100, 22, 20)).toBe(false);
    c.node_bound_widgets = false;
    expect(c.nodeWidgetFits(node, 40, 22, 20)).toBe(true);
});
test('title truncates at rest and reveals full text when selected', () => {
    const c = canvas();
    Object.assign(c, { getNodeIcon: () => null, title_text_font: '14px Arial' });
    const ctx = { fillText: jest.fn(), measureText: text => ({ width: text.length * 8 }) };
    const node = { size: [80, 30], flags: {}, constructor: {}, getTitle: () => 'A long node title' };
    c.drawNodeTitleText(node, ctx, 30, false);
    expect(ctx.fillText.mock.calls[0][0]).not.toBe('A long node title');
    node.is_selected = true;
    c.drawNodeTitleText(node, ctx, 30, true);
    expect(ctx.fillText.mock.calls[1][0]).toBe('A long node title');
});
