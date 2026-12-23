import { jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { LGraph } from '../src/lgraph.js';
import { LGraphNode } from '../src/lgraphnode.js';
import { LiteGraph } from '../src/litegraph.js';
import '../src/nodes/base.js';
import '../src/nodes/events.js';
import '../src/nodes/graphics.js';
import '../src/nodes/math.js';

beforeAll(() => LiteGraph.initialize());
const globals = new Map();
function install(name, value) {
    if (!globals.has(name)) globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
}
afterEach(() => {
    jest.restoreAllMocks();
    for (const [name, descriptor] of globals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
    }
    globals.clear();
});
const make = type => LiteGraph.createNode('graphics/' + type);
const read = (node, values) => jest.spyOn(node, 'getInputData').mockImplementation(slot => values[slot]);
const flush = () => Promise.resolve();

test('the shipped Image Fade workflow retains its Graphics settings and wiring', () => {
    install('document', { createElement: () => ({ getContext: () => drawingContext() }) });
    const url = new URL('../apps/editor/examples/graphics/image_fade.JSON', import.meta.url);
    const saved = JSON.parse(readFileSync(url, 'utf8'));
    const graph = new LGraph();
    graph.configure(saved, false, {compatibilityProfile: "legacy"});
    const graphics = nodes => nodes.filter(node => node.type.startsWith('graphics/')).map(node => ({
        id: node.id,
        type: node.type,
        mode: node.mode,
        properties: node.properties,
        inputs: (node.inputs ?? []).map(({ name, type, link }) => [name, type, link]),
        outputs: (node.outputs ?? []).map(({ name, type, links }) => [name, type, links]),
    }));
    expect(graphics(graph.serialize().nodes)).toEqual(graphics(saved.nodes));
});

test('Image ignores obsolete callbacks, saves no dropped URL, and releases the owned URL', () => {
    const images = [];
    install('document', { createElement: () => {
        const image = { width: 0, height: 0, removeAttribute: jest.fn() };
        images.push(image);
        return image;
    } });
    jest.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dropped');
    const revoke = jest.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const graph = new LGraph();
    const node = graph.add(make('image'));
    node.setProperty('url', 'old.png');
    const late = images[0].onload;
    node.setProperty('url', 'new.png');
    late();
    expect(node.boxcolor).toBe('#F95');
    expect(images[0].onload).toBeNull();
    expect(images[0].removeAttribute).toHaveBeenCalledWith('src');

    node.onDropFile({});
    expect(node.serialize().properties.url).toBe('');
    const image = images.at(-1);
    image.width = image.height = 10;
    image.onload();
    node.onExecute();
    expect(node.getOutputData(0)).toBe(image);
    graph.remove(node);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:dropped');
    expect(image.onload).toBeNull();
});

test('Video seeks to zero and releases media on replacement or removal', () => {
    const videos = [];
    install('document', { createElement: () => {
        const video = { videoWidth: 100, videoHeight: 50, currentTime: 9, duration: 10,
            pause: jest.fn(), load: jest.fn(), removeAttribute: jest.fn() };
        videos.push(video);
        return video;
    } });
    const graph = new LGraph();
    const node = graph.add(make('video'));
    read(node, [0]);
    node.configure({ properties: { url: 'first.mp4', use_proxy: false } });
    expect(videos).toHaveLength(1);
    node.onExecute();
    expect(node.getOutputData(1)).toBe(0);
    expect(videos[0].pause).toHaveBeenCalled();

    node.setProperty('url', 'second.mp4');
    expect(videos[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(videos[0].load).toHaveBeenCalledTimes(1);
    expect(node.getOutputData(0)).toBeNull();
    graph.remove(node);
    expect(videos[1].removeAttribute).toHaveBeenCalledWith('src');
    graph.add(node);
    node.onExecute();
    expect(videos[2].src).toBe('second.mp4');
});

test('Webcam stops obsolete permission results and can capture again after stopping', async () => {
    const pending = [];
    const getUserMedia = jest.fn(() => new Promise(resolve => pending.push(resolve)));
    install('navigator', { mediaDevices: { getUserMedia } });
    install('document', { createElement: () => ({}) });
    const graph = new LGraph();
    const node = graph.add(make('webcam'));
    node.onExecute();
    node.onExecute();
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    node.onStop();
    node.onExecute();
    const old = { stop: jest.fn() };
    pending[0]({ getTracks: () => [old] });
    await flush();
    expect(old.stop).toHaveBeenCalledTimes(1);
    expect(node._video).toBeFalsy();

    const current = { stop: jest.fn() };
    pending[1]({ getTracks: () => [current] });
    await flush();
    expect(node._video.srcObject).toBeTruthy();
    graph.remove(node);
    expect(current.stop).toHaveBeenCalledTimes(1);
    expect(node._video).toBeNull();
});

function drawingContext() {
    const ctx = { globalAlpha: 0.8, fillStyle: 'blue', clearRect: jest.fn(), fillRect: jest.fn() };
    let saved;
    ctx.save = () => { saved = [ctx.globalAlpha, ctx.fillStyle]; };
    ctx.restore = () => { [ctx.globalAlpha, ctx.fillStyle] = saved; };
    return ctx;
}

test('drawing nodes apply the saved style and restore shared canvas state', () => {
    const ctx = drawingContext();
    const observed = [];
    const canvas = { getContext: () => ctx };
    class Image {}
    install('HTMLImageElement', Image);
    ctx.drawImage = () => observed.push(['image', ctx.globalAlpha, ctx.fillStyle]);
    ctx.fillRect = () => observed.push(['rect', ctx.globalAlpha, ctx.fillStyle]);
    const image = make('drawImage');
    const rectangle = make('drawRectangle');
    image.setProperty('opacity', 0.5);
    rectangle.setProperty('opacity', 0.25);
    rectangle.setProperty('color', 'red');
    const graph = new LGraph();
    const source = graph.add(new LGraphNode());
    source.addOutput('image', 'image');
    graph.add(image);
    source.connect(0, image, 1);
    source.setOutputData(0, new Image());
    const getInputData = image.getInputData.bind(image);
    jest.spyOn(image, 'getInputData').mockImplementation(slot => slot === 0 ? canvas : getInputData(slot));
    read(rectangle, [canvas, 0, 0, 10, 10]);
    image.onExecute();
    rectangle.onExecute();
    expect(observed).toEqual([['image', 0.4, 'blue'], ['rect', 0.2, 'red']]);
    expect(ctx.globalAlpha).toBe(0.8);
    expect(ctx.fillStyle).toBe('blue');
});

test('Fade retains the saved fallback when wired and Crop clears missing frames', () => {
    class Image { width = 32; height = 16; }
    install('HTMLImageElement', Image);
    const ctx = drawingContext();
    ctx.fillRect = jest.fn();
    const alpha = [];
    ctx.drawImage = () => alpha.push(ctx.globalAlpha);
    install('document', { createElement: () => ({ getContext: () => ctx }) });
    const fade = make('imagefade');
    fade.onAdded();
    fade.setProperty('fade', 0.3);
    const input = [null, new Image(), 0];
    read(fade, input);
    fade.onExecute();
    expect(fade.properties.fade).toBe(0.3);
    input[2] = undefined;
    fade.onExecute();
    expect(alpha).toEqual([0, 0.3]);
    expect(ctx.globalAlpha).toBe(0.8);

    const crop = make('cropImage');
    crop.onAdded();
    const frame = [new Image()];
    read(crop, frame);
    crop.onExecute();
    expect(crop.getOutputData(0)).toBe(crop.canvas);
    frame[0] = null;
    crop.onExecute();
    expect(ctx.clearRect).toHaveBeenCalledTimes(2);
    expect(crop.getOutputData(0)).toBeNull();
});
