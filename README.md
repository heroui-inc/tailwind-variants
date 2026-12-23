<p align="center">
  <a href="https://tailwind-variants.org">
    <img width="20%" src=".github/assets/isotipo.png" alt="tailwind-variants" />
    <h1 align="center">tailwind-variants</h1>
  </a>
</p>
<p align="center">
  The <em>power</em> of Tailwind combined with a <em>first-class</em> variant API.<br><br>
  <a href="https://www.npmjs.com/package/tailwind-variants">
    <img src="https://img.shields.io/npm/dm/tailwind-variants.svg?style=flat-round" alt="npm downloads">
  </a>
  <a href="https://www.npmjs.com/package/tailwind-variants">
    <img alt="NPM Version" src="https://badgen.net/npm/v/tailwind-variants" />
  </a>
  <a href="https://github.com/heroui-inc/tailwind-variants/blob/main/LICENSE">
    <img src="https://img.shields.io/npm/l/tailwind-variants?style=flat" alt="License">
  </a>
</p>

## Features

- First-class variant API
- Slots support
- Composition support (including multi-extend)
- Fully typed
- Framework agnostic
- Built-in conflict resolution
- Debugging and tracing (experimental)
- Tailwind CSS v4 support

## Installation

```bash
npm i tailwind-variants
# or
yarn add tailwind-variants
# or
pnpm add tailwind-variants
```

**Lite:** import from `tailwind-variants/lite` for a smaller bundle without conflict resolution.

**Upgrading?**

- v3 → v4: [migration guide](./.docs/migrations/v3-to-v4.md)
- v2 → v3: [migration guide](./.docs/migrations/v2-to-v3.md)
- v1 → v2: [migration guide](./.docs/migrations/v1-to-v2.md)

## Quick Start

```js
import { tv } from "tailwind-variants";

const button = tv({
  base: "font-medium bg-blue-500 text-white rounded-full active:opacity-80",
  variants: {
    color: {
      primary: "bg-blue-500 text-white",
      secondary: "bg-purple-500 text-white",
    },
    size: {
      sm: "text-sm",
      md: "text-base",
      lg: "px-4 py-3 text-lg",
    },
  },
  compoundVariants: [
    {
      size: ["sm", "md"],
      class: "px-3 py-1",
    },
  ],
  defaultVariants: {
    size: "md",
    color: "primary",
  },
});

button({ size: "sm", color: "secondary" });
// => "font-medium rounded-full active:opacity-80 bg-purple-500 text-white text-sm px-3 py-1"
```

> **Note:** The `responsiveVariants` option was removed. Add responsive classes to your class names
> instead. See [Tailwind CSS v4](https://tailwind-variants.org/docs/tailwind-v4).

## Usage

Conflict resolution is built in, so no extra merge package is needed. `cn`, `twMerge`, and `clsx`
are exported too. See [Class resolution](https://tailwind-variants.org/docs/class-resolution).

- `tailwind-variants`: `tv` and the class name utilities, with conflict resolution
- `tailwind-variants/lite`: `tv` without conflict resolution, or with your own merge function
- `tailwind-variants/merge`: the merge utilities only, without `tv`
- `tailwind-variants/config`: the default entry plus custom merge
  [configuration](https://tailwind-variants.org/docs/configuration)

## Documentation

For full documentation, visit [tailwind-variants.org](https://tailwind-variants.org).

- [Quick start](https://tailwind-variants.org/docs/quick-start)
- [Variants](https://tailwind-variants.org/docs/variants)
- [Slots](https://tailwind-variants.org/docs/slots)
- [Extending](https://tailwind-variants.org/docs/extending)
- [Class resolution](https://tailwind-variants.org/docs/class-resolution)
- [Configuration](https://tailwind-variants.org/docs/configuration)
- [TypeScript](https://tailwind-variants.org/docs/typescript)
- [Migration](https://tailwind-variants.org/docs/migration)
- [API reference](https://tailwind-variants.org/docs/api-reference)

## Acknowledgements

- [**cva**](https://github.com/joe-bell/cva) ([Joe Bell](https://github.com/joe-bell) and
  [contributors](https://github.com/joe-bell/cva/graphs/contributors)): this project started as an
  extension of `cva`. If you don't need the features listed
  [here](https://www.tailwind-variants.org/docs/comparison), we recommend it.
- [**Stitches**](https://stitches.dev/) ([Modulz](https://modulz.app)): the pioneers of the
  `variants` API movement.
- [**shadcn-ui/cn**](https://github.com/shadcn-ui/cn) ([shadcn](https://github.com/shadcn)): the
  merge engine is a snapshot of `cn`.
- [**tailwind-merge**](https://github.com/dcastil/tailwind-merge)
  ([Dany Castillo](https://github.com/dcastil)): the conflict rules.
- [**cnfast**](https://github.com/aidenybai/cnfast) ([Aiden Bai](https://github.com/aidenybai)): the
  inspiration for the argument cache.
- [**clsx**](https://github.com/lukeed/clsx) ([Luke Edwards](https://github.com/lukeed)): the
  argument semantics.

The last four are MIT licensed. See [LICENSE](./LICENSE) and the linked repositories.

## Community

We're excited to see the community raise issues and provide feedback. Whether it's a feature request,
bug report, or a project to showcase, please get involved!

- [Discord](https://discord.gg/9b6yyZKmH4)
- [Twitter](https://twitter.com/getnextui)
- [GitHub Discussions](https://github.com/heroui-inc/tailwind-variants/discussions)

## Contributing

Contributions are always welcome!

- [Contributing guidelines](./CONTRIBUTING.md)
- [Code of conduct](./CODE_OF_CONDUCT.md)
- [Security policy](./SECURITY.md)

## Authors

- Junior Garcia ([@jrgarciadev](https://github.com/jrgarciadev))
- Tianen Pang ([@tianenpang](https://github.com/tianenpang))

## License

Licensed under the [MIT License](./LICENSE).
