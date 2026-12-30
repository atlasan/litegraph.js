# Socket and widget labels at editing zoom

> **Date** 2026-12-03 · **Kind** execution · **Status** final · **Base** `LG/dev` @ `00df4e7a` plus working-tree editor fixes

Socket and widget labels now show at editing zoom by default, including on narrow nodes. The new **Socket and widget labels** canvas option switches between this default and hover-only labels. Near, midrange and overview each have an override; the inherited overview hides labels. Socket value visibility remains independent, and widgets must still fit inside their nodes. Number, choice and toggle controls fit the available label and value text beside their controls.

The Firefox smoke suite checks the drawn socket and widget names on a narrow node at 100%, 70%, and 30%, and verifies both idle and hovered states in hover-only mode. See the [editor guide](../../docs/guide.md#small-node-presentation).

The canvas menu Search action now opens on the correct canvas and inserts at the original menu position. Firefox covers activation and insertion from both `A` and right-click.

`npm run check` passed (1,215 Jest tests, 185 integration tests, 34 Firefox scenarios, and five browser/Node parity cases). The Sequence and Widget Input captures showed no browser errors; the narrow counter toggles now separate the shortened label from the state.
