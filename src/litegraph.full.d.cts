// Additional exports included in the node catalog bundles.
export * from './litegraph.cjs';
import { LGraphNode, LGraph, LGraphNodeConstructor } from './litegraph.cjs';
/** Metadata on LiteGraph.getNodeType('input/gamepad'); not a constructor export.
 * These historical host tables do not remap native controller sampling. */
export type GamepadInputConstructor = LGraphNodeConstructor & {
    zero: Float32Array;
    buttons: string[];
    mapping: Record<string, number>;
    mapping_array: string[];
    CENTER: 0;
    LEFT: 1;
    RIGHT: 2;
    UP: 4;
    DOWN: 8;
};
/** Host conversion of a type-1 WebSocket payload. Validate its fields; return synchronously. */
export type RemoteObjectDecoder = (data: Readonly<Record<string, unknown>>) => unknown;
/** Instance interface for the registered network/websocket type, not a constructor export. */
export interface WebSocketClientNode extends LGraphNode {
    /** Live per-node override; not serialized, copied to clones or retained after removal. */
    registerObjectDecoder(name: string, decode: RemoteObjectDecoder): () => void;
    receive(message: unknown): void;
    connectSocket(): void;
    disconnectSocket(): void;
}
/** Instance interface for the registered network/webrtc type, not a constructor export. */
export interface WebRTCNode extends LGraphNode {
    peerConnection: RTCPeerConnection | null;
    dataChannel: RTCDataChannel | null;
    createPeerConnection(createOffer?: boolean): RTCPeerConnection | null;
    /** Completes queued SDP operations; ICE gathering may publish the description later. */
    applyDescription(value: string, type: 'offer' | 'answer'): Promise<void>;
    /** @deprecated Use applyDescription(value, 'offer') or the offer input. No removal date. */
    handleOffer(value: string): Promise<void>;
    /** @deprecated Use applyDescription(value, 'answer') or the answer input. No removal date. */
    handleAnswer(value: string): Promise<void>;
    /** Without an argument, binds the channel already assigned to dataChannel. */
    setupDataChannel(channel?: RTCDataChannel | null): void;
    closeDataChannel(): void;
    closePeer(): void;
}
export declare class DOMSelector extends LGraphNode {}
export declare class DOMSelectorAll extends LGraphNode {}
export declare class HtmlNode extends LGraphNode {
    static size: [number, number];
    setHtml(html: string): void;
    htmlCreateElement(): void;
    htmlRefreshElement(): void;
    htmlRemoveElement(): void;
}
export declare class JsonViewerNode extends LGraphNode {
    static size: [number, number];
    setHtml(html: string): void;
    htmlCreateElement(): void;
    htmlRefreshElement(): void;
    htmlRemoveElement(): void;
}
export declare class HtmlEventListener extends LGraphNode {}
export declare class HtmlEventListenerRemove extends LGraphNode {}
export declare class HtmlValue extends LGraphNode {}
export declare class HtmlValueSet extends LGraphNode {}
export declare class HtmlCreateElement extends LGraphNode {}
export declare class HtmlAppendChild extends LGraphNode {}
export declare class HtmlRemoveElement extends LGraphNode {}
export declare class HtmlElementStyle extends LGraphNode {}
/** Texture objects are supplied by the host's optional LiteGL integration. */
export declare class LGraphTexture extends LGraphNode {
    static image_preview_size: number;
    static loadTextureCallback: ((name: string, options?: object) => unknown) | null;
    static UNDEFINED: 0;
    static PASS_THROUGH: 1;
    static COPY: 2;
    static LOW: 3;
    static HIGH: 4;
    static REUSE: 5;
    static DEFAULT: 2;
    static replaceCode(code: string, context: Record<string, string>): string;
    static getTexturesContainer(): Record<string, unknown>;
    static getTexture(name: string): unknown;
    static loadTexture(name: string, options?: object): unknown;
}
export declare class LGShaderContext {
    vs_template: string;
    fs_template: string;
    buffer_names: Record<string, string>;
    extra: Record<string, unknown>;
    clear(): void;
    addUniform(name: string, type: string, value?: unknown): void;
    addFunction(name: string, code: string, destinations?: Record<string, unknown>): void;
    addCode(hook: string, code: string, destinations?: Record<string, unknown>): void;
    /** Release the native program owned by this context; generated code remains usable. */
    dispose(): void;
    computeCodeBlocks(graph: LGraph, extraUniforms?: Record<string, string>): unknown;
}
export declare function valueToGLSL(value: number | ArrayLike<number>, type?: string, precision?: number): string;
