import { LiteGraph } from "./litegraph.js";

export class ContextMenu {

    /**
    * @constructor
    * @param {Array<Object>} values (allows object { title: "Nice text", callback: function ... })
    * @param {Object} options [optional] Some options:\
    * - title: title to show on top of the menu
    * - callback: function to call when an option is clicked, it receives the item information
    * - ignore_item_callbacks: ignores the callback inside the item, it just calls the options.callback
    * - event: you can pass a MouseEvent, this way the ContextMenu appears in that position
    * - isCustomEvent: added to allow not default events
    * - onClose: called once when the menu closes (chosen, dismissed or closeAll)
    * An entry may have `onHover(over, value)`, called when the pointer enters and leaves it.
    *
    *   Rendering notes: This is only relevant to rendered graphs, and is rendered using HTML+CSS+JS.
    */
    constructor(values, options = {}) {
        this.options = options;
        options.scroll_speed ??= 0.1;
        options.filter_enabled ??= true;
        this.menu_elements = [];

        this.#linkToParent();
        this.#validateEventClass();
        this.#createRoot();
        this.#bindEvents();
        this.setTitle(this.options.title);
        this.addItems(values);
        this.#insertMenu();
        const keyboard = LiteGraph.settings?.get("LiteGraph.Menu.Keyboard") ?? "search";
        if (keyboard !== "off") this.#enableKeyboard(keyboard === "search" && options.filter_enabled);
        this.#calculateBestPosition();
    }

    #createRoot() {
        const doc = this.parentMenu?.root.ownerDocument ?? this.options.event?.target?.ownerDocument ?? document;
        const root = this.root = doc.createElement("div");
        if (this.options.className) {
            root.className = this.options.className;
        }
        root.classList.add("litegraph","litecontextmenu","litemenubar-panel");
        root.close = () => this.close(); // closeAll closes through close(), so options.onClose runs
        root.style.minWidth = "80px";
        root.style.minHeight = "10px";
        return root;
    }

    #bindEvents() {
        const root = this.root;

        LiteGraph.log_info("**contextmenu**", "binding events on root", root, this);

        root.style.pointerEvents = "none";
        setTimeout(() => {
            root.style.pointerEvents = "auto";
        }, 100); // delay so the mouse up event is not caught by this element

        // this prevents the default context browser menu to open in case this menu was created when pressing right button
        root.addEventListener("pointerup", (e) => {
            // LiteGraph.log?.("pointerevents: ContextMenu up root prevent");
            e.preventDefault();
            return true;
        });
        root.addEventListener("contextmenu", (e) => {
            if (e.button != 2) {
                // right button
                return false;
            }
            e.preventDefault();
            return false;
        });
        root.addEventListener("pointerdown", (e) => {
            // LiteGraph.log?.("pointerevents: ContextMenu down");
            if (e.button == 2) {
                this.close();
                e.preventDefault();
                return true;
            }
        });
        // The wheel scrolls a long menu and never reaches the canvas or page below it.
        root.addEventListener("wheel", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const range = root.scrollHeight - root.clientHeight;
            if (range <= 0) return;
            const line = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? root.clientHeight : 1;
            const before = root.scrollTop;
            root.scrollTop = Math.max(0, Math.min(range, before + e.deltaY * line));
            // a submenu stays anchored to its entry, which just moved
            if (root.scrollTop !== before) this.current_submenu?.close(e, true);
        }, { passive: false });
        root.addEventListener("pointerenter", (_event) => {
            // LiteGraph.log?.("pointerevents: ContextMenu enter");
            if (root.closing_timer) {
                clearTimeout(root.closing_timer);
            }
        });
    }

    #linkToParent() {
        const parentMenu = this.options.parentMenu;
        if (!parentMenu)
            return;
        if (parentMenu.constructor !== this.constructor) {
            LiteGraph.log_error("contextmenu", "linkToParent", "parentMenu must be of class ContextMenu, ignoring it");
            this.options.parentMenu = null;
            return;
        }
        this.parentMenu = parentMenu;
        this.parentMenu.lock = true;
        this.parentMenu.current_submenu = this;
    }

    #validateEventClass() {
        if(!this.options.event)
            return;

        if(this.options.isCustomEvent){
            LiteGraph.log_verbose("contextmenu", "linkToParent", "Custom event for ContextMenu.", this.options.event);
            return;
        }

        // why should we ignore other events ?
        // use strings because comparing classes between windows doesnt work
        const eventClass = this.options.event.constructor.name;
        if ( eventClass !== "MouseEvent" &&
            eventClass !== "CustomEvent" &&
            eventClass !== "PointerEvent"
        ) {
            LiteGraph.log_warn(`Event passed to ContextMenu is not of type MouseEvent or CustomEvent. Was originally ignoring it. (${eventClass})`);
            // this.options.event = null;
        }
    }

    #enableKeyboard(search) {
        const root = this.root;
        const doc = root.ownerDocument;
        const filter = search ? doc.createElement("input") : null;
        if (filter) {
            filter.type = "search";
            filter.hidden = true;
            filter.className = "context-menu-filter";
            filter.placeholder = "Filter menu";
            filter.setAttribute("aria-label", "Filter menu");
            root.prepend(filter);
        }
        root.tabIndex = -1;
        this.keyboardTarget = root;
        this.previousFocus = this.parentMenu?.previousFocus ?? doc.activeElement;
        let selected;
        const selectable = () => this.menu_elements.filter((item) => item.do_click && !item.hidden && !item.classList.contains("separator"));
        const highlight = (item, scroll = false) => {
            selected?.classList.remove("selected");
            selected = item;
            item?.classList.add("selected");
            if (scroll) item?.scrollIntoView?.({ block: "nearest" });
        };
        highlight(selectable()[0]);
        const updateFilter = () => {
            filter.hidden = !filter.value;
            this.keyboardTarget = filter.hidden ? root : filter;
            this.keyboardTarget.focus({ preventScroll: true });
            const terms = filter.value.toLocaleLowerCase().trim().split(/\s+/);
            for (const item of this.menu_elements) {
                item.hidden = !!filter.value && (!item.value || !terms.every((term) => item.textContent.toLocaleLowerCase().includes(term)));
            }
            const items = selectable();
            highlight(items.includes(selected) ? selected : items[0]);
            this.#calculateBestPosition();
        };
        filter?.addEventListener("input", updateFilter);
        root.addEventListener("pointermove", (event) => {
            const item = event.target.closest(".litemenu-entry");
            if (item?.do_click && item !== selected) highlight(item);
        });
        root.addEventListener("keydown", (event) => {
            const items = selectable();
            const index = items.indexOf(selected);
            if (filter?.hidden && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
                if (this.options.onType) this.options.onType(event.key);
                else {
                    filter.value = event.key;
                    updateFilter();
                }
            } else if (event.key === "Escape" && filter?.value) {
                filter.value = "";
                updateFilter();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                const direction = event.key === "ArrowDown" ? 1 : -1;
                highlight(items[(index + direction + items.length) % items.length], true);
            } else if (event.key === "Escape" || (event.key === "ArrowLeft" && this.parentMenu && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey)) {
                this.close(event, true);
                if (this.parentMenu) this.parentMenu.keyboardTarget?.focus({ preventScroll: true });
                else if (doc.activeElement === doc.body) this.previousFocus?.focus({ preventScroll: true });
            } else if (event.key === "Enter" || (event.key === "ArrowRight" && selected?.classList.contains("has_submenu"))) {
                selected?.click();
            } else {
                if (filter && event.key !== "Tab") event.stopPropagation();
                return;
            }
            event.preventDefault();
            event.stopPropagation();
        });
        (doc.defaultView.requestAnimationFrame ?? queueMicrotask)(() => {
            if (root.isConnected && !this.current_submenu) this.keyboardTarget.focus({ preventScroll: true });
        });
    }

    /**
     * Creates a title element if it doesn't have one.
     * Sets the title of the menu.
     * @param {string} title - The title to be set.
     */
    setTitle(title) {
        if (!title)
            return;
        this.titleElement ??= document.createElement("div");
        const element = this.titleElement;
        element.className = "litemenu-title";
        element.innerHTML = title;
        if(!this.root.parentElement)
            this.root.appendChild(element);
    }

    /**
     * Adds a set of values to the menu.
     * @param {Array<string|object>} values - An array of values to be added.
     */
    addItems(values) {

        for (let i = 0; i < values.length; i++) {
            let name = values[i];

            if (typeof name !== 'string') {
                name = name && name.content !== undefined ? String(name.content) : String(name);
            }

            let value = values[i];
            
            // this.menu_elements.push(this.addItem(name, value, this.options));
            this.addItem(name, value, this.options);
        }
    }

    #insertMenu() {
        const doc = this.parentMenu?.root.ownerDocument ?? this.options.event?.target?.ownerDocument ?? document;
        const parent = doc.fullscreenElement ?? doc.body;
        const root = this.root;
        const that = this;
        parent.appendChild(this.root);
    }

    #calculateBestPosition() {
        const options = this.options;
        const root = this.root;

        const doc = root.ownerDocument;
        const viewport = doc.documentElement;
        const width = viewport.clientWidth || doc.defaultView.innerWidth;
        const height = viewport.clientHeight || doc.defaultView.innerHeight;
        if (options.scale) {
            // Quarter steps keep the menu text on the pixel grid (Comfy 0b161c1).
            root.style.transform = `scale(${Math.round(options.scale * 4) * 0.25})`;
            root.style.transformOrigin = "top left";
        }
        // Fit the menu in the viewport before measuring it; a scaled menu needs the unscaled limit.
        const scale = options.scale ? Math.round(options.scale * 4) * 0.25 || 1 : 1;
        root.style.maxHeight = `${Math.max(40, (height - 8) / scale)}px`;
        const rect = root.getBoundingClientRect();
        const event = options.event;
        let left = options.left ?? ((event?.clientX ?? 10) - 10);
        let top = options.top ?? ((event?.clientY ?? 10) - (options.title ? 30 : 10));
        if (this.parentMenu) {
            const parent = this.parentMenu.root.getBoundingClientRect();
            const anchor = this.parentMenu.activeEntry?.getBoundingClientRect();
            const right = parent.right + 2;
            const availableLeft = parent.left - 2;
            left = right + rect.width <= width || width - right >= availableLeft ? right : availableLeft - rect.width;
            top = anchor?.top ?? top;
        }
        left = Math.max(0, Math.min(left, width - rect.width - 4));
        top = Math.max(4, Math.min(top, height - rect.height - 4));
        this.top_original = top;

        root.style.left = `${left}px`;
        root.style.top = `${top}px`;
        // whatever is left below the top edge scrolls (wheel, keyboard or scrollbar)
        root.style.maxHeight = `${Math.max(40, (height - top - 4) / scale)}px`;

    }

    /**
     * Adds an item to the menu.
     * @param {string} name - The name of the item.
     * @param {object | null} value - The value associated with the item.
     * @param {object} [options={}] - Additional options for the item.
     * @returns {HTMLElement} - The created HTML element representing the added item.
     */
    addItem(name, value, options = {}) {

        // value.callbacks_on_element_created ??= false; 

        LiteGraph.log_verbose("contextmenu", "addItem", ...arguments);

        const element = document.createElement("div");
        element.className = "litemenu-entry submenu";

        let disabled = false;
        var thisItem = element;

        if (value === null) {
            element.classList.add("separator");
        } else {
            element.innerHTML = value?.title ?? name;
            element.value = value;
            if (value?.tooltip) element.title = value.tooltip;

            if (value) {
                if (value.disabled) {
                    disabled = true;
                    element.classList.add("disabled");
                }
                if (value.submenu || value.has_submenu) {
                    element.classList.add("has_submenu");
                }
            }

            if (typeof value == "function") {
                element.dataset["value"] = name;
                element.onclick_callback = value;
            } else {
                element.dataset["value"] = value;
            }

            if (value.className) {
                element.className += " " + value.className;
            }
            // stable item id (LiteGraph.menus): for host styling and tests
            if (typeof value.id === "string") element.dataset.menuId = value.id;
            // execute element additional construction function
            if(typeof(value.callbacks_on_element_created)!=="undefined"){
                if(typeof(value.callbacks_on_element_created)=="function"){
                    value.callbacks_on_element_created = [value.callbacks_on_element_created];
                }
                var thisMenu = this;
                value.callbacks_on_element_created.forEach((fun)=>{
                    if(typeof(fun)=="function"){
                        LiteGraph.log_debug("contextmenu", "addItem", "callbacks_on_element_created", element, fun);
                        fun(element, thisMenu);
                    }
                })
            }
        }

        this.root.appendChild(element);

        if (!disabled) {
            element.addEventListener("click", handleMenuItemClick);
            element.do_click = function(event, ignore_parent_menu){
                // LiteGraph.log_verbose("contextmenu", "addItem", "do_click", "handleMenuItemClick", "this", this, "thisItem", thisItem, "event", event, "ignore_parent_menu", ignore_parent_menu);
                if(!event){
                    LiteGraph.log_warn("contextmenu", "addItem", "do_click", "has no event", ...arguments);
                }else if(!event.clientX){
                    LiteGraph.log_warn("contextmenu", "addItem", "do_click", "event has no clientX info", event);
                }else{
                    LiteGraph.log_verbose("contextmenu", "addItem", "do_click", "has clientX", event);
                }
                handleMenuItemClick.call(thisItem, event, ignore_parent_menu);
            };
        }
        // value.onHover(over, value): an entry can preview what it would do (the canvas highlights a link target)
        if (!disabled && typeof value?.onHover === "function") {
            element.addEventListener("pointerenter", () => value.onHover(true, value));
            element.addEventListener("pointerleave", () => value.onHover(false, value));
        }
        if (!disabled && options.autoopen) {
            element.addEventListener("pointerenter",(event) => {
                const value = this.value;
                if (!value || !value.has_submenu) {
                    return;
                }
                // if it is a submenu, autoopen like the item was clicked
                handleMenuItemClick.call(this, event);
            });
        }

        var that = this;

        function handleMenuItemClick(event) {
            const value = this.value;
            that.activeEntry = this;
            if (event?.type === "click" && event.detail === 0) {
                const rect = this.getBoundingClientRect();
                event = new this.ownerDocument.defaultView.MouseEvent("click", { clientX: rect.right, clientY: rect.top + rect.height / 2 });
            }
            let closeParent = true;

            LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "process", value,event,options,closeParent,this.current_submenu,this);

            // Close any current submenu
            that.current_submenu?.close(event);

            // Execute global callback
            if (options.callback) {
                LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "global callback",this,value,options,event,that,options.node);
                
                const globalCallbackResult = options.callback.call(this, value, options, event, that, options.node);
                if (globalCallbackResult === true) {
                    LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "global callback processed, dont close parent?", globalCallbackResult);
                    closeParent = false;
                }else{
                    LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "global callback processed, will close parent", globalCallbackResult);
                }
            }

            // Handle special cases
            if (value) {
                if (value.callback && !options.ignore_item_callbacks && value.disabled !== true) {

                    LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "using value callback and !ignore_item_callbacks",this,value,options,event,that,options.node);
                    const itemCallbackResult = value.callback.call(this, value, options, event, that, options.extra);
                    if (itemCallbackResult === true) {
                        closeParent = false;
                    }
                }
                if (value.submenu) {
                    LiteGraph.log_debug("contextmenu", "handleMenuItemClick", "SUBMENU",this,value,value.submenu.options,event,that,options);

                    if (!value.submenu.options) {
                        // throw new Error("contextmenu", "handleMenuItemClick", "submenu needs options");
                        LiteGraph.log_warn("contextmenu", "handleMenuItemClick", "SUBMENU", "submenu needs options");
                        return;
                    }
                    // Recursively create submenu
                    new that.constructor(value.submenu.options, {
                        callback: value.submenu.callback,
                        event: event,
                        parentMenu: that,
                        ignore_item_callbacks: value.submenu.ignore_item_callbacks,
                        title: value.submenu.title,
                        extra: value.submenu.extra,
                        autoopen: options.autoopen,
                        filter_enabled: value.submenu.filter_enabled ?? options.filter_enabled,
                    });
                    closeParent = false;
                }
            }

            // Close parent menu if necessary and not locked
            if (closeParent && !that.lock) {
                that.close();
            }
        }
        
        // push to menu_elements here
        this.menu_elements.push(element);

        return element;
    }

    /**
     * Closes this menu.
     * @param {Event} [e] - The event that triggered the close action.
     * @param {boolean} [ignore_parent_menu=false] - Whether to ignore the parent menu when closing.
     */
    close(e, ignore_parent_menu) {
        if (!this._closed) {
            this._closed = true;
            try { this.options.onClose?.(this); } catch (error) { LiteGraph.log_error("contextmenu", "onClose failed", error); }
        }
        if (this.parentMenu) {
            this.parentMenu.lock = false;
            this.parentMenu.current_submenu = null;
            if (!ignore_parent_menu) {
                if (e === undefined) this.parentMenu.close();
                else if (!ContextMenu.isCursorOverElement(e, this.parentMenu.root)) {
                    ContextMenu.trigger(this.parentMenu.root, "pointerleave", e);
                }
            }
        }
        this.current_submenu?.close(e, true);

        if (this.root.closing_timer) {
            clearTimeout(this.root.closing_timer);
        }

        if (this.root.parentNode) {
            this.root.parentNode.removeChild(this.root);
        }
    }

    /**
     * Closes all open ContextMenus in the specified window.
     * @param {Window} [ref_window=window] - The window object to search for open menus.
     */
    static closeAll = (ref_window = window) => {
        const elements = ref_window?.document?.querySelectorAll(".litecontextmenu");
        if (!elements || !elements.length)
            return;

        elements.forEach((element) => {
            if (element.close) {
                element.close();
            } else {
                element.parentNode?.removeChild(element);
            }
        });
    };

    /**
     * Triggers an event on the specified element with the given event name and parameters.
     * @param {HTMLElement} element - The element on which to trigger the event.
     * @param {string} event_name - The name of the event to trigger.
     * @param {Object} params - Additional parameters to include in the event.
     * @param {HTMLElement} origin - The origin of the event <currently not supported as CustomEvent can't have a target!>
     * @returns {CustomEvent} - The created CustomEvent instance.
     * @BUG: Probable bug related to params, origin not being configured/populated correctly
     */
    static trigger(element, event_name, params, origin) {
        const evt = new CustomEvent(event_name, {
            bubbles: true,
            cancelable: true,
            detail: params,
        });
        Object.defineProperty(evt, 'target', { value: origin });
        if (element.dispatchEvent) {
            element.dispatchEvent(evt);
        } else if (element.__events) {
            element.__events.dispatchEvent(evt);
        }
        return evt;
    }

    // returns the top most menu
    getTopMenu() {
        return this.options.parentMenu?.getTopMenu() ?? this;
    }

    getFirstEvent() {
        return this.options.parentMenu?.getFirstEvent() ?? this.options.event;
    }

    static isCursorOverElement(event, element) {
        return LiteGraph.isInsideRectangle(event.clientX, event.clientY, element.left, element.top, element.width, element.height);
    }
}
