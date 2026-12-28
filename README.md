# node-inspect-extracted

This library provides an as-faithful-as-possible implementation of Node.js's
[`util.inspect`](https://nodejs.org/api/util.html#util_util_inspect_object_options) function.

It was built in such a way that it can be kept up-to-date with node's
[implementation](https://github.com/nodejs/node/blob/master/lib/internal/util/inspect.js),
by taking the code directly from node's repo, and changing nothing but the
`require()` statements.  All of the node built-in functions are emulated.
Many of the incompatibilities generated from that emulation are not
interesting for Web use cases.

## Installation

```bash
npm install node-inspect-extracted
```

## Use

This should work in node (for testing) and browsers, using either `require`, `import`, or as `window.Inspect` if you include this in your page as a script tag.

With `require`:

```js
const util = require('node-inspect-extracted');
console.log(util.inspect(1));
```

With `import`:

```mjs
import util from 'node-inspect-extracted';
console.log(util.inspect(2));
```

From the browser:

```html
<script src="https://unpkg.com/node-inspect-extracted/dist/inspect.js"></script>
<script>
  console.log(util.inspect(3));
</script>
```

## API

The following [`util`](https://nodejs.org/api/util.html) functions:

- [`inspect(object[,showHidden|options[,depth [, colors]]])`](https://nodejs.org/api/util.html#util_util_inspect_object_showhidden_depth_colors)
- [`format(format[, ...args])`](https://nodejs.org/api/util.html#util_util_format_format_args)
- [`formatWithOptions(inspectOptions, format[, ...args])`](https://nodejs.org/api/util.html#util_util_formatwithoptions_inspectoptions_format_args)

And these extras:

- `Proxy(target, handler)`: a wrapper for the normal [`Proxy`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy) class that allows the `showProxy` option of inspect to work.
- `stylizeWithColor(str, styleType)`: colorize `str` with ANSI escapes according to the styleType
- `stylizeWithHTML(str, styleType)`: colorize `str` with HTML span tags

## Colors

If you specify `{colors: true}` in the inspect options, you will get ANSI
escape codes, just as you would in Node.  That's unlikely to be helpful to you
on the Web, so you might want `stylizeWithHTML`, which is also exported from the package:

```mjs
import { inspect, stylizeWithHTML } from 'node-inspect-extracted';
inspect({ a: 1 }, {
  compact: false,
  stylize: stylizeWithHTML,
});
```

which yields this ugly HTML:

```html
{
  a: <span style="color:yellow;">1</span>
}
```

If you want better HTML, the [lightly-documented](https://nodejs.org/api/util.html#util_custom_inspection_functions_on_objects) `stylize` option requires
a function that takes two parameters, a string, and a class name.  The mappings
from class names to colors is in `inspect.styles`, so start with this:

```mjs
import { inspect } from 'node-inspect-extracted';
function stylizeWithHTML(str, styleType) {
  const style = inspect.styles[styleType];
  if (style !== undefined) {
    return `<span style="color:${style};">${str}</span>`;
  }
  return str;
}
inspect({ a: 1 }, {
  compact: false,
  stylize: stylizeWithHTML,
});
```

## Known Limitations

- If you want your
   [`Proxy`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Proxy)
   objects to have their internal object inspected, you may use the `Proxy`
   constructor exported by this project.  That was done mostly for test coverage
   purposes. It is not recommended for production code.
- [`arguments`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/arguments)
   objects are not treated specially.
   [[bug](https://github.com/hildjj/node-inspect-extracted/issues/1)]
- Several of the existing type checks (corresponding to Node's
   [`util.types`](https://nodejs.org/api/util.html#util_util_types)) are
   weaker than the ones in Node, which has the freedom to use internal
   capabilities of the runtime.  This means you can fake out the type
   detection to get output different than node.
   [[bug](https://github.com/hildjj/node-inspect-extracted/issues/2)]
- Objects that have been mangled with `Object.setPrototypeOf`
   do not retain their original type information.
   [[bug](https://github.com/hildjj/node-inspect-extracted/issues/3)]
- `Promise` state is not visible.  All Promises will show up as
   `Promise< pending >` no matter what state they are in.
- `Map` and `Set` iterators will not show their internal state because that
   cannot be done from unprivileged code without modifying the iterator.
   Entry iterators are not distinguished from value iterators.
   [[bug](https://github.com/hildjj/node-inspect-extracted/issues/4)]
- `WeakMap` and `WeakSet` will not show their contents, because those contents
   cannot be iterated over in unprivileged code.
- Colorful stack traces are not completely accurate with respect to what
   modules are Node-internal.  This doesn't matter on the Web.

## Developing

Run `pnpm install` and `pnpm test` to build and test the package.

### Reviewing Node.js changes

`pnpm check` runs [@cto.af/sync-extracted](https://www.npmjs.com/package/@cto.af/sync-extracted)
and requires Node.js 22.12.0 or newer and Git.
The checker reads a local Node.js checkout with the history referenced by
`tools/lastExtract.js`. It defaults to `../../track/node` relative to this
package. For a sibling checkout, set `NODE_SOURCE` to its absolute path.

1. Run `pnpm check` to list changed upstream files. Use `pnpm check --diff`
   to see the original Node.js changes.
2. Run `pnpm check --review` to preview how those changes would affect this
   package. Git merges each local file with the upstream working copy using
   the recorded upstream revision as the common ancestor. The preview shows
   the diff against your local file and leaves both checkouts unchanged.
3. Run `pnpm check --apply src/inspect.js` to write a proposed merge.
   Commit or stash edits to affected files first. The checker checks all
   destinations before writing and leaves the results unstaged. Conflicts
   appear inline with local, base and upstream sections, in that order.
4. Resolve conflicts, inspect `git diff`, and run `pnpm test` and `pnpm lint`.
   Check browser and older Node compatibility even for clean merges.
5. Run `pnpm check --update src/inspect.js` to acknowledge the reviewed
   upstream revision. This is a manual sign-off. It requires committed
   upstream contents and does not verify that you accepted every change.
   Review and commit the manifest alongside your edits.

All modes accept one or more exact local or upstream paths. Omitting paths
selects the entire manifest. Entries without a local mapping are available
through `--diff` and skipped during merges. The default check exits with
status 1 for changed files. Review and apply exit with status 1 for merge
conflicts. Errors exit with status 2.

Tests run mostly against the pre-webpack source at the moment, but there are
some spot checks for the webpack output.

## Supported Node.js versions

This project only supports versions of Node that the Node team is [currently
supporting](https://github.com/nodejs/Release#release-schedule).  Ava's
[support statement](https://github.com/avajs/ava/blob/master/docs/support-statement.md)
is what we will be using as well.  Currently, that means Node `22`+ is
required.  Older versions of node may work, but issues may not be fixed for them.

## LICENSE

This code is an adaptation of the Node.js internal implementation, mostly from
the file lib/internal/util/inspect.js, which does not have the Joyent
copyright header.  The maintainers of this package will not assert copyright
over this code, but will assign ownership to the Node.js contributors, with
the same license as specified in the Node.js codebase; the portion adapted
here should all be plain MIT license.

[![Tests](https://github.com/hildjj/node-inspect-extracted/workflows/Tests/badge.svg)](https://github.com/hildjj/node-inspect-extracted/actions?query=workflow%3ATests)
[![codecov](https://codecov.io/gh/hildjj/node-inspect-extracted/graph/badge.svg?token=LIN5FW09AZ)](https://codecov.io/gh/hildjj/node-inspect-extracted)
