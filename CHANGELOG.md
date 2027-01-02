# Changelog

## [1.14.1](https://github.com/lora-studio/lora-studio/compare/v1.14.0...v1.14.1) (2027-01-02)


### 🐛 Bug Fixes

* **backend:** detach watched desktop stdin pipe to prevent Windows subprocess deadlocks ([#225](https://github.com/lora-studio/lora-studio/issues/225)) ([4aec8ab](https://github.com/lora-studio/lora-studio/commit/4aec8ab448869a82796e55fb1992d29e97b4ada9))
* **desktop:** fingerprint bundled backend sources to refresh venv on reinstall or update ([#227](https://github.com/lora-studio/lora-studio/issues/227)) ([8c558b7](https://github.com/lora-studio/lora-studio/commit/8c558b7b2d06738158a7e699fdf60886f7eef999))

## [1.14.0](https://github.com/lora-studio/lora-studio/compare/v1.13.0...v1.14.0) (2027-01-02)


### 🚀 Features

* **autotag:** replace post-process phrase stripping with prompt-driven captions ([#201](https://github.com/lora-studio/lora-studio/issues/201)) ([83704e1](https://github.com/lora-studio/lora-studio/commit/83704e1502ac11a5b2baea06034978af70aeae72))
* **catalog:** move AI tools onto unified 3-layer model registry ([#199](https://github.com/lora-studio/lora-studio/issues/199)) ([d33c1ef](https://github.com/lora-studio/lora-studio/commit/d33c1ef5fc1b73aef459fc6408c51d195b04bc36))
* **compare:** add synchronized all-models grid comparison for upscale variants ([#203](https://github.com/lora-studio/lora-studio/issues/203)) ([b412846](https://github.com/lora-studio/lora-studio/commit/b41284619b54bdfd0b1cdc404abb5a010eb66f1d))
* **dataset:** add delete actions and prevent skeleton flicker in duplicate cleaner ([#222](https://github.com/lora-studio/lora-studio/issues/222)) ([6966cf7](https://github.com/lora-studio/lora-studio/commit/6966cf771c30926cd078c4bce792ca553857edb3))
* **dataset:** support renaming photos and video clips in dataset prep ([#204](https://github.com/lora-studio/lora-studio/issues/204)) ([8d206d8](https://github.com/lora-studio/lora-studio/commit/8d206d8aa6e1691b564433b4501d5e0eb986ca99))
* **import:** support HEIC/HEIF and auto-convert non-native image formats ([#197](https://github.com/lora-studio/lora-studio/issues/197)) ([2e085b7](https://github.com/lora-studio/lora-studio/commit/2e085b7d1ba413caba4bc8a568d37921d47878ab))
* **presets:** replace speed/quality tiers with editable presets ([#200](https://github.com/lora-studio/lora-studio/issues/200)) ([41973b7](https://github.com/lora-studio/lora-studio/commit/41973b7f0f320467ce2eee508c45967b45c01be8))
* **projects:** add gallery-style multiselect and bulk actions in projects and trash ([#205](https://github.com/lora-studio/lora-studio/issues/205)) ([334d7c7](https://github.com/lora-studio/lora-studio/commit/334d7c7e7f9094eb778be16d27846998057cbbc1))
* **training:** add quantization precision selector (FP8 / uint4 / uint3) ([#193](https://github.com/lora-studio/lora-studio/issues/193)) ([c18269e](https://github.com/lora-studio/lora-studio/commit/c18269eb77f4b69a82c6e44f1d473c44b7b578b2))
* **training:** derive default run name from project name ([#206](https://github.com/lora-studio/lora-studio/issues/206)) ([39e0dc0](https://github.com/lora-studio/lora-studio/commit/39e0dc0d163b49fe87a37e5c20655cf189e93ad9))
* **upscale:** persist upscale variants from original across batch and compare ([#202](https://github.com/lora-studio/lora-studio/issues/202)) ([f82a9f0](https://github.com/lora-studio/lora-studio/commit/f82a9f0e01ffbdf5e5a89b076525e522a63d9cb3))


### 🐛 Bug Fixes

* **backend:** harden worker crash recovery, deletion safety, and media edge cases ([#215](https://github.com/lora-studio/lora-studio/issues/215)) ([de345f0](https://github.com/lora-studio/lora-studio/commit/de345f0fda26a8d9c4aba224d5fa5366d5277a43))
* **compare:** align upscale photo selector and fix zoomed divider drag ([#195](https://github.com/lora-studio/lora-studio/issues/195)) ([e63e6fe](https://github.com/lora-studio/lora-studio/commit/e63e6fe093c1288c227e8b2047fb241b9a7b457b))
* **dataset:** keep upscale variants and compare synced on rotate and flip ([#221](https://github.com/lora-studio/lora-studio/issues/221)) ([2bd3fc6](https://github.com/lora-studio/lora-studio/commit/2bd3fc62125f0471020ecdf048ab120826355c0e))
* **dataset:** preserve multi-selection on context menu batch actions ([#223](https://github.com/lora-studio/lora-studio/issues/223)) ([b7119e9](https://github.com/lora-studio/lora-studio/commit/b7119e970f08b2190436d1115db651653b9367af))
* **dataset:** preserve pre-upscale edits and sync upscale variants across compare and health ([#213](https://github.com/lora-studio/lora-studio/issues/213)) ([4c1cb39](https://github.com/lora-studio/lora-studio/commit/4c1cb392d01e812a9f38b489233dc323c6f79204))
* **dataset:** refresh pipeline and analytics after worker jobs finish ([#224](https://github.com/lora-studio/lora-studio/issues/224)) ([d0414e9](https://github.com/lora-studio/lora-studio/commit/d0414e9cd7b5ecc803e297bf1ea59a8833082a84))
* **dataset:** strip JPEG HDR gain maps on display to prevent zoom tile artifacts ([#196](https://github.com/lora-studio/lora-studio/issues/196)) ([b63415f](https://github.com/lora-studio/lora-studio/commit/b63415f52f6b5c67e5fd4328ba9e34fa98f3cd1c))
* **desktop:** harden backend lifecycle, storage switch recovery, and close guard ([#212](https://github.com/lora-studio/lora-studio/issues/212)) ([7454a01](https://github.com/lora-studio/lora-studio/commit/7454a01ba4d4118d071ba783f97b169324b173d4))
* **diagnostics:** classify CUDA AcceleratorError out of memory as cuda_oom ([#192](https://github.com/lora-studio/lora-studio/issues/192)) ([e9c2a6f](https://github.com/lora-studio/lora-studio/commit/e9c2a6fc9bff5db306b2af32b9bd817267f4a3a3))
* **diagnostics:** classify Windows pagefile error 1455 as system_ram_oom ([#191](https://github.com/lora-studio/lora-studio/issues/191)) ([c7435a5](https://github.com/lora-studio/lora-studio/commit/c7435a56280ae0b4843ff3b3a5efc8b799a0617e))
* **presets:** restore default form values on reset and track training preset edits ([#214](https://github.com/lora-studio/lora-studio/issues/214)) ([c75f22d](https://github.com/lora-studio/lora-studio/commit/c75f22d138eff403ff51d5fb7f96fd114755b5bc))
* **streams:** eliminate SSE completion races and recover streams on disconnect ([#210](https://github.com/lora-studio/lora-studio/issues/210)) ([f5097a2](https://github.com/lora-studio/lora-studio/commit/f5097a253437c358951b0387b93ebaba00232e06))
* **training:** cap Windows CUDA pinned memory to prevent ai-toolkit OOM ([#194](https://github.com/lora-studio/lora-studio/issues/194)) ([1d68f51](https://github.com/lora-studio/lora-studio/commit/1d68f517bd22be3f40a9172b2d4943038b17d6d8))
* **ui:** cache and prefetch diagnostics report to eliminate open flicker ([#188](https://github.com/lora-studio/lora-studio/issues/188)) ([2fa61be](https://github.com/lora-studio/lora-studio/commit/2fa61be70fad3409ff6bfdeb7d293a2dc763b6c2))
* **web:** eliminate query-cache races and sync cross-screen state ([#211](https://github.com/lora-studio/lora-studio/issues/211)) ([af48ed0](https://github.com/lora-studio/lora-studio/commit/af48ed00207e62b580f1ee5078c39c6595ecde21))
* **web:** remove transition lag and re-renders during zoomed photo pan ([#186](https://github.com/lora-studio/lora-studio/issues/186)) ([4b3314c](https://github.com/lora-studio/lora-studio/commit/4b3314c57a1768b8872684c22f088c9e83f913d9))
* **web:** render video export samples, surface load errors, and preserve inspector caption drafts ([#216](https://github.com/lora-studio/lora-studio/issues/216)) ([2e6be99](https://github.com/lora-studio/lora-studio/commit/2e6be992244c7f8c56527a8484cc4a2b37c8246a))


### 🎨 UI

* **compare:** remove bottom range slider from split comparison canvas ([#220](https://github.com/lora-studio/lora-studio/issues/220)) ([85af6c9](https://github.com/lora-studio/lora-studio/commit/85af6c980ac73c998712803e4101ff15fd4240d7))
* **dataset:** align toolbar heights, fix subbar/compare overflow, and polish inspector details ([#217](https://github.com/lora-studio/lora-studio/issues/217)) ([cb0d988](https://github.com/lora-studio/lora-studio/commit/cb0d9883d90b6619e2e9578334f44ad2e4221a8f))
* **dataset:** polish right inspector hierarchy, alignment, and caption editor ([#209](https://github.com/lora-studio/lora-studio/issues/209)) ([889740b](https://github.com/lora-studio/lora-studio/commit/889740b20d90fb1645b46884a7b4c82fc75aa2c2))
* **dataset:** separate Health step from Data gallery and inspector ([#207](https://github.com/lora-studio/lora-studio/issues/207)) ([f5a15b9](https://github.com/lora-studio/lora-studio/commit/f5a15b98bc7033a1754359af6ef6a7dc0f2fc890))
* **projects:** align layout, controls, and card hierarchy on projects home and trash ([#208](https://github.com/lora-studio/lora-studio/issues/208)) ([4014597](https://github.com/lora-studio/lora-studio/commit/401459796b1fd873197dc8cffb0880ae3841f887))
* **storage:** deduplicate disk cards and streamline data directory move ([#189](https://github.com/lora-studio/lora-studio/issues/189)) ([7300bfb](https://github.com/lora-studio/lora-studio/commit/7300bfbd5d9f63369bc89199ca06d6e50e752883))
* **web:** polish projects selection dock, settings control alignment, and contrast ([#218](https://github.com/lora-studio/lora-studio/issues/218)) ([148a139](https://github.com/lora-studio/lora-studio/commit/148a139e92376678c39d005f478dce6b6e1ef47e))


### ⚡ Performance

* **catalog:** sync model registry on startup and cache training presets ([#198](https://github.com/lora-studio/lora-studio/issues/198)) ([b57c931](https://github.com/lora-studio/lora-studio/commit/b57c9319bfd93c5a8149acf61ced4598291e7934))

## [1.13.0](https://github.com/lora-studio/lora-studio/compare/v1.12.0...v1.13.0) (2026-12-30)


### 🚀 Features

* **dataset:** separate trigger word from stored captions with dynamic composition ([#184](https://github.com/lora-studio/lora-studio/issues/184)) ([0722373](https://github.com/lora-studio/lora-studio/commit/0722373d9cf13f9f66942aab1fb1fb665963c24e))
* **desktop:** add custom window titlebar for windows and linux ([#177](https://github.com/lora-studio/lora-studio/issues/177)) ([6ef09f6](https://github.com/lora-studio/lora-studio/commit/6ef09f6ba8277bad1672d84006a40f8378e4eba1))


### 🐛 Bug Fixes

* **training:** sanitize raw subprocess banners and tqdm bars in phase messages ([#176](https://github.com/lora-studio/lora-studio/issues/176)) ([dc4059e](https://github.com/lora-studio/lora-studio/commit/dc4059ef1c9af98276496d9ab6ff0f5c861b06f8))
* **ui:** eliminate dialog and popup close flicker ([#179](https://github.com/lora-studio/lora-studio/issues/179)) ([57a63ad](https://github.com/lora-studio/lora-studio/commit/57a63adc16dafa963d5ae2c25d39df6b0c357a90))
* **ui:** scope modals and drawers below custom desktop titlebar ([#181](https://github.com/lora-studio/lora-studio/issues/181)) ([98de858](https://github.com/lora-studio/lora-studio/commit/98de8586613d2db341327248568e5d89e4fd4750))
* **web:** stabilize Tauri drag-and-drop listener to prevent overlay flicker ([#174](https://github.com/lora-studio/lora-studio/issues/174)) ([2f1e35b](https://github.com/lora-studio/lora-studio/commit/2f1e35b3edb09c9c61cf4029e91d2715d81e18cf))


### 🎨 UI

* **dataset:** replace manual export path with native folder picker ([#183](https://github.com/lora-studio/lora-studio/issues/183)) ([d180347](https://github.com/lora-studio/lora-studio/commit/d180347c58d3565a9ea0c2c97a2a642223ad871b))
* **dataset:** widen and align import dropdown menus ([#182](https://github.com/lora-studio/lora-studio/issues/182)) ([1f78f0f](https://github.com/lora-studio/lora-studio/commit/1f78f0fdc413bc23aa9ee4740a281b0aef43bccb))
* **desktop:** harden desktop shell UX and add copy/paste context menu ([#178](https://github.com/lora-studio/lora-studio/issues/178)) ([7d735f8](https://github.com/lora-studio/lora-studio/commit/7d735f82a83d5ec31c66e1b262835e0dd52080c9))
* **web:** remove backend mode indicator from header and settings ([#180](https://github.com/lora-studio/lora-studio/issues/180)) ([9c8213f](https://github.com/lora-studio/lora-studio/commit/9c8213f26f6106eaf40c5b56ba9233a29ea5f87c))


### 🛠 Refactors

* **storage:** organize data directory into projects and system ([#185](https://github.com/lora-studio/lora-studio/issues/185)) ([59fb6dd](https://github.com/lora-studio/lora-studio/commit/59fb6dd14f2597d21b68eff6caf8462e115405b6))

## [1.12.0](https://github.com/lora-studio/lora-studio/compare/v1.11.0...v1.12.0) (2026-12-29)


### 🚀 Features

* **reports:** add WSL2 reporting and Dataset Studio hardware/issue diagnostics ([#157](https://github.com/lora-studio/lora-studio/issues/157)) ([823ffc5](https://github.com/lora-studio/lora-studio/commit/823ffc514f72e7ee24886ce6b5f914c0f90c43d0))
* **rocm:** add WSL2 rocminfo detection, localhost host discovery, and Linux RDNA2 GFX override ([#153](https://github.com/lora-studio/lora-studio/issues/153)) ([b53c681](https://github.com/lora-studio/lora-studio/commit/b53c681507b7593532be620105856041a1e9bdf9))


### 🐛 Bug Fixes

* **backend:** clean up old comparison runs before publishing terminal state ([#164](https://github.com/lora-studio/lora-studio/issues/164)) ([a1ea5d1](https://github.com/lora-studio/lora-studio/commit/a1ea5d192250dd825bb40f9b32f30a1ff245c29a))
* **backend:** harden path safety, offload async I/O, fix leaks, and narrow exception catches ([#159](https://github.com/lora-studio/lora-studio/issues/159)) ([f572f2b](https://github.com/lora-studio/lora-studio/commit/f572f2bc35a655c8fa134dabac3624934d30c0c5))
* **backend:** resolve critical deadlocks, race conditions, and runner bugs ([#158](https://github.com/lora-studio/lora-studio/issues/158)) ([5ec212e](https://github.com/lora-studio/lora-studio/commit/5ec212e49bd152bc9408cb9c6f4e0f6d279f80e3))
* **rocm:** remove unstable native Windows ROCm path and clarify platf… ([#151](https://github.com/lora-studio/lora-studio/issues/151)) ([15a893f](https://github.com/lora-studio/lora-studio/commit/15a893ff5ee1f03393d002f8d11c93c7833b768a))
* **rocm:** resolve CodeQL URL substring alert and harden ROCm index check ([#155](https://github.com/lora-studio/lora-studio/issues/155)) ([f7d1394](https://github.com/lora-studio/lora-studio/commit/f7d1394d6dda03f1b488ef08c2b4578e017ebd85))
* **web:** eliminate high-priority race conditions, SSE leaks, and stuck loading flags ([#163](https://github.com/lora-studio/lora-studio/issues/163)) ([151954e](https://github.com/lora-studio/lora-studio/commit/151954ecd83e935b05ba233c3b85076427efd1a8))
* **web:** prevent backend health probe deadlock in StrictMode and retry ([#169](https://github.com/lora-studio/lora-studio/issues/169)) ([dd07d09](https://github.com/lora-studio/lora-studio/commit/dd07d099b28a15f4eb5fe013c202b900880c8c36))
* **web:** resolve remaining wave 2 race conditions and set-state-in-effect warnings ([#165](https://github.com/lora-studio/lora-studio/issues/165)) ([31ec906](https://github.com/lora-studio/lora-studio/commit/31ec906b008d4c7a69773f0549d4c86a30737372))


### 🎨 UI

* **header:** unify projects breadcrumb and eliminate layout shift ([#170](https://github.com/lora-studio/lora-studio/issues/170)) ([01a8804](https://github.com/lora-studio/lora-studio/commit/01a88045d1382483cbf6c82f68f25976c4f7159c))
* **remote:** add WSL2 local GPU preset and setup guide ([#154](https://github.com/lora-studio/lora-studio/issues/154)) ([904023f](https://github.com/lora-studio/lora-studio/commit/904023fffd5ca0b41a35af9d98706769aaf78e33))
* **web:** add view transitions and sliding stepper indicator ([#173](https://github.com/lora-studio/lora-studio/issues/173)) ([42d8fbb](https://github.com/lora-studio/lora-studio/commit/42d8fbb388f6835700d335a3dd2c406342656802))
* **web:** embed settings sub-flows and eliminate stacked modals ([#172](https://github.com/lora-studio/lora-studio/issues/172)) ([f318ad6](https://github.com/lora-studio/lora-studio/commit/f318ad6c8ea66eb4e2a9ecda5ff2ddd9edba53b2))
* **web:** replace content spinners with shimmer skeletons and client SWR cache ([#171](https://github.com/lora-studio/lora-studio/issues/171)) ([1ee1582](https://github.com/lora-studio/lora-studio/commit/1ee15827340a4bac016f1c50bb07a89a061900bb))


### 🛠 Refactors

* **backend:** extract shared utilities, SSE broker, installer base, and settings store ([#161](https://github.com/lora-studio/lora-studio/issues/161)) ([c7bbb6c](https://github.com/lora-studio/lora-studio/commit/c7bbb6c0c439b3d1f4eaa08dcafe4301e1fe0d67))
* **backend:** reorganize package structure and split oversized modules ([#162](https://github.com/lora-studio/lora-studio/issues/162)) ([37676f1](https://github.com/lora-studio/lora-studio/commit/37676f1e20986e31f1c3bcd00e18922480b0fa02))
* **web:** extract shared helpers, unify duplicated components, and adopt shadcn/ui primitives ([#167](https://github.com/lora-studio/lora-studio/issues/167)) ([a2112a6](https://github.com/lora-studio/lora-studio/commit/a2112a6957d5c5e635774314d7bdd1609634ecd4))
* **web:** reorganize folders, unify hook names, and decompose oversized files ([#168](https://github.com/lora-studio/lora-studio/issues/168)) ([c95ded0](https://github.com/lora-studio/lora-studio/commit/c95ded06b719239ccc9e79c09d12c51df9d49aeb))


### 📚 Documentation

* **readme:** update AMD ROCm requirements to RDNA 3+ on Linux/WSL2 ([#156](https://github.com/lora-studio/lora-studio/issues/156)) ([784fa41](https://github.com/lora-studio/lora-studio/commit/784fa41bbd9b5fe7730555efbd1e30f1f2a73e8e))

## [1.11.0](https://github.com/lora-studio/lora-studio/compare/v1.10.0...v1.11.0) (2026-12-28)


### 🚀 Features

* **dataset:** add project Trash with soft delete, restore, and auto-purge ([#142](https://github.com/lora-studio/lora-studio/issues/142)) ([c21e244](https://github.com/lora-studio/lora-studio/commit/c21e2447d1c6daf83ffdcfda8049131396551c96))
* **storage:** add native folder picker, disk space indicators, and managed package caches ([#140](https://github.com/lora-studio/lora-studio/issues/140)) ([b311d97](https://github.com/lora-studio/lora-studio/commit/b311d97fdad1af1976758f92e214870a06d26a68))
* **storage:** add Storage Manager with usage overview, unused model cleanup, and cache tools ([#143](https://github.com/lora-studio/lora-studio/issues/143)) ([cd195d8](https://github.com/lora-studio/lora-studio/commit/cd195d836dfec2fd03dd5d849446fe59f82b3604))
* **storage:** support relocating Data Directory to another drive with DB path rewriting ([#141](https://github.com/lora-studio/lora-studio/issues/141)) ([a51d662](https://github.com/lora-studio/lora-studio/commit/a51d662c9409c07acc7b23b9db6402465d493ad3))


### 🎨 UI

* **settings:** reorganize settings into 6 cohesive sections ([#144](https://github.com/lora-studio/lora-studio/issues/144)) ([6bce60f](https://github.com/lora-studio/lora-studio/commit/6bce60f860d7d6dc8925b1f3748ac8cb3daeba06))
* **training:** promote registry presets, add dataset-aware step hints, and clarify model badges ([#137](https://github.com/lora-studio/lora-studio/issues/137)) ([4ce1431](https://github.com/lora-studio/lora-studio/commit/4ce14314fd16b408830a0d3a1dca50acf4600496))
* **training:** rework local checkpoint detection and collapsed locator ([#139](https://github.com/lora-studio/lora-studio/issues/139)) ([8d169d2](https://github.com/lora-studio/lora-studio/commit/8d169d251f561f555ce7ec3bc075bde074640bab))

## [1.10.0](https://github.com/lora-studio/lora-studio/compare/v1.9.0...v1.10.0) (2026-12-27)


### 🚀 Features

* **training:** add 3-layer declarative model and preset registry sync ([#133](https://github.com/lora-studio/lora-studio/issues/133)) ([cfcf746](https://github.com/lora-studio/lora-studio/commit/cfcf7462bf89b38ad0dcae7e38ca23eec1fe8c06))
* **training:** add opt-in anonymous hardware compatibility reports ([#135](https://github.com/lora-studio/lora-studio/issues/135)) ([84547e8](https://github.com/lora-studio/lora-studio/commit/84547e87825ca6cde285dc81e1dabc9951a867e7))


### 🐛 Bug Fixes

* **training:** auto-tune memory in standard mode and on target switch ([#134](https://github.com/lora-studio/lora-studio/issues/134)) ([86ecc9d](https://github.com/lora-studio/lora-studio/commit/86ecc9d0cd382625e7192eec17ab8eccae127e35))


### 🎨 UI

* **settings:** move hardware reports to dedicated Privacy tab ([#136](https://github.com/lora-studio/lora-studio/issues/136)) ([c1af5a7](https://github.com/lora-studio/lora-studio/commit/c1af5a76197f909b21bf41c3cedd645017075992))
* **updates:** use card surface background on update release card ([#128](https://github.com/lora-studio/lora-studio/issues/128)) ([d667fd8](https://github.com/lora-studio/lora-studio/commit/d667fd833d6791aaa840a9eede70530b76a85e8a))

## [1.9.0](https://github.com/lora-studio/lora-studio/compare/v1.8.0...v1.9.0) (2026-12-25)


### 🚀 Features

* **training:** replace speed-quality slider with model-aware training presets ([#123](https://github.com/lora-studio/lora-studio/issues/123)) ([68603a5](https://github.com/lora-studio/lora-studio/commit/68603a5ff24cc9df15e9275b1444b6e759e54362))
* **training:** warn in preflight on caption style mismatch ([#125](https://github.com/lora-studio/lora-studio/issues/125)) ([743ade9](https://github.com/lora-studio/lora-studio/commit/743ade9d3bc457b2e56506236da96456af102644))


### 🐛 Bug Fixes

* **training:** reset stale base model when switching projects ([#124](https://github.com/lora-studio/lora-studio/issues/124)) ([c2d2812](https://github.com/lora-studio/lora-studio/commit/c2d2812583b971f61a8c4ff7857f95d9723b0b00))
* **training:** track checkpoint comparisons in active jobs dock and fix preview grid layout ([#127](https://github.com/lora-studio/lora-studio/issues/127)) ([05e9cf0](https://github.com/lora-studio/lora-studio/commit/05e9cf042ca38c05d1bcc3d6426bc8094f582940))


### 🎨 UI

* **dataset:** unify image and video detail views and remove legacy breadcrumbs ([#121](https://github.com/lora-studio/lora-studio/issues/121)) ([60949a2](https://github.com/lora-studio/lora-studio/commit/60949a2ae489bcd6efbc9f8f9e137cab5f2ff3d1))
* **training:** remove source dataset picker and unify trigger word at project level ([#118](https://github.com/lora-studio/lora-studio/issues/118)) ([ec5ec21](https://github.com/lora-studio/lora-studio/commit/ec5ec212f479554dc1531368b19fba384ca04a88))
* **web:** replace native video controls with studio player ([#120](https://github.com/lora-studio/lora-studio/issues/120)) ([b4f43bd](https://github.com/lora-studio/lora-studio/commit/b4f43bd17a42d7ac9ad981966fee629266900b7e))
* **web:** stabilize hardware bar metric widths ([#122](https://github.com/lora-studio/lora-studio/issues/122)) ([c4ec5a2](https://github.com/lora-studio/lora-studio/commit/c4ec5a24c2b5761efa100dad5c7bdabce973e82d))


### ⚡ Performance

* **training:** cache SDXL text embeddings when sampling is disabled and configure CUDA allocator ([#126](https://github.com/lora-studio/lora-studio/issues/126)) ([b3ef0ab](https://github.com/lora-studio/lora-studio/commit/b3ef0abda115336f84af05c349a9cdeb0dde56d4))

## [1.8.0](https://github.com/lora-studio/lora-studio/compare/v1.7.0...v1.8.0) (2026-12-24)


### 🚀 Features

* **dataset:** add contextual project placeholders and trigger word validation ([#116](https://github.com/lora-studio/lora-studio/issues/116)) ([659e0b6](https://github.com/lora-studio/lora-studio/commit/659e0b6334252e94ecd179af3b8e1360631cff0d))
* **dataset:** unify batch upscaler and compare studio with shared presets and auto-scale ([#110](https://github.com/lora-studio/lora-studio/issues/110)) ([ef379cb](https://github.com/lora-studio/lora-studio/commit/ef379cbb826c96ccb4d67432903eeade00d6bb10))
* **projects:** add modality filtering and project pinning ([#117](https://github.com/lora-studio/lora-studio/issues/117)) ([29ba2c8](https://github.com/lora-studio/lora-studio/commit/29ba2c84fe899309abd2c13567a9de51fce4621b))


### 🐛 Bug Fixes

* **backend:** fall back to pip for ROCm wheels rejected by uv 0.14+ ([#105](https://github.com/lora-studio/lora-studio/issues/105)) ([9a00fc0](https://github.com/lora-studio/lora-studio/commit/9a00fc05fae593d768886ebc96d95575589f2f0e))
* **training:** sync live stepper status and auto-open active run ([#107](https://github.com/lora-studio/lora-studio/issues/107)) ([091dc15](https://github.com/lora-studio/lora-studio/commit/091dc155769961b05292039d781bd51c791b7d66))


### 🎨 UI

* **gallery:** redesign image and video galleries for native desktop UX ([#109](https://github.com/lora-studio/lora-studio/issues/109)) ([a1b5be9](https://github.com/lora-studio/lora-studio/commit/a1b5be9da4de4b61ab7794ecf49888c6177b5d8b))
* **navigation:** remove redundant left sidebars and streamline workspace ([#108](https://github.com/lora-studio/lora-studio/issues/108)) ([994666f](https://github.com/lora-studio/lora-studio/commit/994666fd4dae15fe67a514a2ccf59b2a80f73a8e))
* **theme:** add extensible modality color system (image cyan, video violet) ([#111](https://github.com/lora-studio/lora-studio/issues/111)) ([773ca93](https://github.com/lora-studio/lora-studio/commit/773ca939a27f6a7580d3fdf006f1b9d7ef1f8106))
* **updates:** show structured changelog, size, and active-task guard in update card ([#112](https://github.com/lora-studio/lora-studio/issues/112)) ([d441974](https://github.com/lora-studio/lora-studio/commit/d4419744f75ad47825e1b32dcacc7ed331888840))

## [1.7.0](https://github.com/itsrodio/lora-studio/compare/v1.6.0...v1.7.0) (2026-12-20)


### 🚀 Features

* **training:** add post-training checkpoint comparison and configurable preview modes ([#96](https://github.com/itsrodio/lora-studio/issues/96)) ([956ed5c](https://github.com/itsrodio/lora-studio/commit/956ed5cc28411468692ec7d3788b431d34a47d5c))
* **video:** add clip trim controls, keyframe extraction, and video health ([#90](https://github.com/itsrodio/lora-studio/issues/90)) ([2272980](https://github.com/itsrodio/lora-studio/commit/2272980e8830d6b8dba366d6280b13ebae183bef))
* **video:** add scene split, FPS resample, and video captioning pipeline ([#92](https://github.com/itsrodio/lora-studio/issues/92)) ([f1b8425](https://github.com/itsrodio/lora-studio/commit/f1b842540d40ed5a4d6c40b481a66933bb3c5275))
* **video:** add Video LoRA projects, FFmpeg clip ingestion, and hover-scrubbing gallery ([#88](https://github.com/itsrodio/lora-studio/issues/88)) ([5a79ae1](https://github.com/itsrodio/lora-studio/commit/5a79ae1270f0426b24762b347885493bb3fdeb73))
* **video:** add Video LoRA training for Wan 2.1, LTX-Video, and HunyuanVideo ([#93](https://github.com/itsrodio/lora-studio/issues/93)) ([0b2e77c](https://github.com/itsrodio/lora-studio/commit/0b2e77c9a7cd02f2fe66270e592f3e9f0bb4a487))


### 🐛 Bug Fixes

* **backend:** harden ffmpeg frame extraction against command injection ([#91](https://github.com/itsrodio/lora-studio/issues/91)) ([921d376](https://github.com/itsrodio/lora-studio/commit/921d376b9e26e732e95effdacbe813e08089887b))
* **shared-types:** serialize OpenAPI floats like JSON.stringify ([#98](https://github.com/itsrodio/lora-studio/issues/98)) ([f1df017](https://github.com/itsrodio/lora-studio/commit/f1df017b5e716e4cb6bff0584ba4f12383fd1e31))
* **ui:** irrational tip for Learning Rate ([#97](https://github.com/itsrodio/lora-studio/issues/97)) ([08953ac](https://github.com/itsrodio/lora-studio/commit/08953ac714e8c312d2be358c3e43ca8e8a3d3fc5))
* **ui:** keep Select dropdowns anchored to triggers on container scroll ([#95](https://github.com/itsrodio/lora-studio/issues/95)) ([efbf799](https://github.com/itsrodio/lora-studio/commit/efbf79998c6892136ff24d04876e77ff4264778b))


### 🎨 UI

* **training:** remove modality toggle and filter custom models by workflow ([#94](https://github.com/itsrodio/lora-studio/issues/94)) ([97dbc6f](https://github.com/itsrodio/lora-studio/commit/97dbc6fc24d60b13e77488ebaf2e7899a5d51326))

## [1.6.0](https://github.com/itsrodio/lora-studio/compare/v1.5.0...v1.6.0) (2026-12-20)


### 🚀 Features

* **projects:** introduce Projects Hub, 4-step stepper, and modality schema ([#84](https://github.com/itsrodio/lora-studio/issues/84)) ([5726f91](https://github.com/itsrodio/lora-studio/commit/5726f91c84c7f09d7ff7995bc284f7acfe58f3c7))


### 🐛 Bug Fixes

* **ci:** rename includeUpdaterJson to uploadUpdaterJson in release build ([#76](https://github.com/itsrodio/lora-studio/issues/76)) ([96f84e5](https://github.com/itsrodio/lora-studio/commit/96f84e539ff368925a7e3e99a3043e1f5d0e3764))
* **dataset:** fix no-op Run Again, auto-select min upscale scale, and persist worker presets ([#82](https://github.com/itsrodio/lora-studio/issues/82)) ([aee9c25](https://github.com/itsrodio/lora-studio/commit/aee9c25fcc34d2b130e013eb82122beaf4411519))
* **web:** fix DuplicatesModal overflow and preflight horizontal scroll ([#85](https://github.com/itsrodio/lora-studio/issues/85)) ([ea983c9](https://github.com/itsrodio/lora-studio/commit/ea983c90e9c497a3caa7995c553615bdcaa8d91f))
* **workers:** prevent cancelled dataset workers from committing items or clobbering status ([#80](https://github.com/itsrodio/lora-studio/issues/80)) ([aff2c2f](https://github.com/itsrodio/lora-studio/commit/aff2c2fd5a4be3525beafa11600ef31a1636f932))


### 🎨 UI

* **dataset:** replace AI Tools dropdown with guided preparation pipeline ([#81](https://github.com/itsrodio/lora-studio/issues/81)) ([541cbc1](https://github.com/itsrodio/lora-studio/commit/541cbc16c0f785e60b4d03ef62fb35dcdf66e6ae))
* **navigation:** move System into clickable HardwareBar and diagnostics drawer ([#83](https://github.com/itsrodio/lora-studio/issues/83)) ([8fa9f35](https://github.com/itsrodio/lora-studio/commit/8fa9f351fdce91bc15b76e03f2f8cad864d1cd4a))
* **studio:** add task presets, unified model badges, and progressive disclosure ([#78](https://github.com/itsrodio/lora-studio/issues/78)) ([4f50e6d](https://github.com/itsrodio/lora-studio/commit/4f50e6ddf7dea2f7abb79d291517d85867a88784))
* **training:** redesign configure screen into two-column layout with sticky preflight ([#79](https://github.com/itsrodio/lora-studio/issues/79)) ([9cac67f](https://github.com/itsrodio/lora-studio/commit/9cac67f135d73efd3655a59c85e916c5c387e7a3))
* **upscale:** hide duplicate bottom split slider in Upscale & Compare ([#87](https://github.com/itsrodio/lora-studio/issues/87)) ([813014d](https://github.com/itsrodio/lora-studio/commit/813014daaac5f7b47ae2ee2172bcd0425ebaa9a4))


### 📚 Documentation

* **readme:** refresh preview GIF with new 4-step studio UI ([#86](https://github.com/itsrodio/lora-studio/issues/86)) ([8e43c2f](https://github.com/itsrodio/lora-studio/commit/8e43c2f1cf5b62790f67b27ab10da5e1a687d35f))

## [1.5.0](https://github.com/itsrodio/lora-studio/compare/v1.4.0...v1.5.0) (2026-12-18)


### 🚀 Features

* **apple:** add Apple Silicon GPU detection, Dataset Studio acceleration, and macOS builds ([#65](https://github.com/itsrodio/lora-studio/issues/65)) ([73ff839](https://github.com/itsrodio/lora-studio/commit/73ff8395a311ffad6fbc75914f8f578175e41deb))
* **headless:** add atomic self-updater, update CLI, and unified WebUI updates ([#68](https://github.com/itsrodio/lora-studio/issues/68)) ([9f26aa0](https://github.com/itsrodio/lora-studio/commit/9f26aa04d49d031b4ae71541b634147f3e5a6d98))
* **headless:** add Linux aarch64 builds, DGX Spark support, and default port 8420     ([#63](https://github.com/itsrodio/lora-studio/issues/63)) ([80660df](https://github.com/itsrodio/lora-studio/commit/80660df915d4323648648efa7823ea8975b0e7e2))
* **remote:** add Remote Headless GPU runner, 1-click pairing, and remote GPU status UI ([#70](https://github.com/itsrodio/lora-studio/issues/70)) ([125c76b](https://github.com/itsrodio/lora-studio/commit/125c76bc7392f3e99b655c35555359c9eb3e0197))
* **remote:** expand host URL auto-detection for Vast.ai, HF Spaces, Tailscale, and public URL overrides ([#71](https://github.com/itsrodio/lora-studio/issues/71)) ([4ddc749](https://github.com/itsrodio/lora-studio/commit/4ddc7491717a2d4d4760d027dd8935b14f09136e))
* **training:** add TrainingBackend abstraction and Apple Silicon mflux runner ([#66](https://github.com/itsrodio/lora-studio/issues/66)) ([740f050](https://github.com/itsrodio/lora-studio/commit/740f05042e1d7e9f91c5c92c647c1c69220280cd))


### 🐛 Bug Fixes

* **backend:** avoid interpolating token env var in startup warning ([#74](https://github.com/itsrodio/lora-studio/issues/74)) ([0f59bce](https://github.com/itsrodio/lora-studio/commit/0f59bce7d4bf887a6f0eff17c1abfc627cf61255))
* **headless:** harden cloud installer, launcher env isolation, and bundled uv discovery ([#72](https://github.com/itsrodio/lora-studio/issues/72)) ([2e2167b](https://github.com/itsrodio/lora-studio/commit/2e2167bbae9e6d01864777ef5b7f88a14cbf0fdc))
* **macos:** enable ad-hoc code signing and document Sequoia Gatekeeper steps ([#67](https://github.com/itsrodio/lora-studio/issues/67)) ([ff6319e](https://github.com/itsrodio/lora-studio/commit/ff6319e9b9699eeb51fe32988cff62e037e235a3))
* **remote:** authenticate Headless WebUI SSE/media via HttpOnly session cookie and add token unlock screen ([#73](https://github.com/itsrodio/lora-studio/issues/73)) ([ab31f04](https://github.com/itsrodio/lora-studio/commit/ab31f04e4664a8fe72473ee8b11fb6ff53346ab2))


### 🎨 UI

* **headless:** add ASCII banner and colorized output to install.sh ([#69](https://github.com/itsrodio/lora-studio/issues/69)) ([48aa3b3](https://github.com/itsrodio/lora-studio/commit/48aa3b3fa500626d215c71c618b6bba4472a9d64))


### ⚙️ CI

* **workflows:** harden release workflow and add CodeQL advanced setup ([#75](https://github.com/itsrodio/lora-studio/issues/75)) ([5bc0ae6](https://github.com/itsrodio/lora-studio/commit/5bc0ae600d60b275d8fcbdf422d120675f6596df))

## [1.4.0](https://github.com/itsrodio/lora-studio/compare/v1.3.0...v1.4.0) (2026-12-18)


### 🚀 Features

* **dataset:** add multi-upscaler preview and before/after image comparison ([#59](https://github.com/itsrodio/lora-studio/issues/59)) ([e8cb0e9](https://github.com/itsrodio/lora-studio/commit/e8cb0e9885a8e883222f1672cb48e9be9e1b76fd))
* **dataset:** add Nomos8k, LSDIR, AnimeSharp, HAT, and DAT upscalers with tile padding ([#56](https://github.com/itsrodio/lora-studio/issues/56)) ([2723e33](https://github.com/itsrodio/lora-studio/commit/2723e3307e7a66c41544dabbef5b2f3627b46707))
* **dataset:** add ONNX YOLO face/person detectors and framing presets for auto-crop ([#57](https://github.com/itsrodio/lora-studio/issues/57)) ([579e153](https://github.com/itsrodio/lora-studio/commit/579e1536a319d7cd2e656cf74bc5cc52eacf0608))
* **dataset:** add WD14 v3 taggers and JoyCaption Beta One captioning ([#53](https://github.com/itsrodio/lora-studio/issues/53)) ([84ba47f](https://github.com/itsrodio/lora-studio/commit/84ba47f6cef3b0e22a289f74ca803df8449e34d9))
* **training:** add declarative base models registry, SDXL finetunes, FP8 Flux, and custom model mode ([#55](https://github.com/itsrodio/lora-studio/issues/55)) ([a49c8c4](https://github.com/itsrodio/lora-studio/commit/a49c8c48c283a12bb5eab5bd8590291b843dbf1e))


### 🎨 UI

* **dataset:** improve Dataset Studio navigation, photo viewer filmstrip, and action flows ([#60](https://github.com/itsrodio/lora-studio/issues/60)) ([75fdc75](https://github.com/itsrodio/lora-studio/commit/75fdc75629a24b0bb0b93cd9e31c31c8441a7210))
* **dataset:** style photo AI Tools button primary and add context submenu ([#58](https://github.com/itsrodio/lora-studio/issues/58)) ([88902b2](https://github.com/itsrodio/lora-studio/commit/88902b2f465c64e1b57aff0b62ac137f4f5c7bb3))
* **hardware:** style GPU vendor accents and unify VRAM load colors ([#61](https://github.com/itsrodio/lora-studio/issues/61)) ([34c941b](https://github.com/itsrodio/lora-studio/commit/34c941bf43381acafc4e6057f57734c4a08aa0da))

## [1.3.0](https://github.com/itsrodio/lora-studio/compare/v1.2.1...v1.3.0) (2026-12-17)


### 🚀 Features

* **dataset,training:** fix demo manifest, add dataset edit dialog, and require captions in preflight ([#46](https://github.com/itsrodio/lora-studio/issues/46)) ([e7a14f3](https://github.com/itsrodio/lora-studio/commit/e7a14f3656caa72ad1a8553c0106ec5eeef14dea))
* **dataset:** require collection metadata on import without manifest and across dialogs ([#48](https://github.com/itsrodio/lora-studio/issues/48)) ([49023a2](https://github.com/itsrodio/lora-studio/commit/49023a2535fc88fbd4e8b5b2954c59751b2419a3))


### 🐛 Bug Fixes

* **amd:** add Windows live GPU telemetry, RDNA2/ROCm7 wheel selection, and torch pinning ([#49](https://github.com/itsrodio/lora-studio/issues/49)) ([cc20b8c](https://github.com/itsrodio/lora-studio/commit/cc20b8c0475859991cee36ad060d8534f9932ae7))

## [1.2.1](https://github.com/itsrodio/lora-studio/compare/v1.2.0...v1.2.1) (2026-12-16)


### 🐛 Bug Fixes

* **dataset:** cap low-res threshold at the assigned bucket's short side ([#45](https://github.com/itsrodio/lora-studio/issues/45)) ([f3bf472](https://github.com/itsrodio/lora-studio/commit/f3bf472b6b6b030259d150f0c3a9a2e27d1c4fcc))


### 📚 Documentation

* **examples:** add demo dataset archive for trying Dataset Studio ([#44](https://github.com/itsrodio/lora-studio/issues/44)) ([1334f59](https://github.com/itsrodio/lora-studio/commit/1334f5977d65efcfc1da9d1f8afc8517df62d8e1))
* **readme:** add Dataset Studio preview GIF ([#42](https://github.com/itsrodio/lora-studio/issues/42)) ([d803eea](https://github.com/itsrodio/lora-studio/commit/d803eeae0f28f214a008d29e420d5cbf308f921d))

## [1.2.0](https://github.com/itsrodio/lora-studio/compare/v1.1.0...v1.2.0) (2026-12-16)


### 🚀 Features

* **rocm:** add AMD ROCm GPU telemetry and training support ([#40](https://github.com/itsrodio/lora-studio/issues/40)) ([6cf2f15](https://github.com/itsrodio/lora-studio/commit/6cf2f15811f01a59d45693fd7ae413a5d8a059ec))


### 🐛 Bug Fixes

* **ci:** update ubuntu apt microsoft repo configuration ([#41](https://github.com/itsrodio/lora-studio/issues/41)) ([0d0d6fe](https://github.com/itsrodio/lora-studio/commit/0d0d6fea978ecad5bb4266d8db923bd049601a72))


### 🎨 UI

* **dashboard:** auto-hide completed runtime install progress bars ([#29](https://github.com/itsrodio/lora-studio/issues/29)) ([34b8b07](https://github.com/itsrodio/lora-studio/commit/34b8b07b01532c3a7586739dba99b28ab178f516))


### 🛠 Refactors

* **backend:** decompose monolithic modules into domain packages ([#32](https://github.com/itsrodio/lora-studio/issues/32)) ([4d34a49](https://github.com/itsrodio/lora-studio/commit/4d34a49086c047b7baf780c7afedad1ccc742678))
* **dataset:** decompose modals, gallery, buckets, and inspector ([#38](https://github.com/itsrodio/lora-studio/issues/38)) ([d94615b](https://github.com/itsrodio/lora-studio/commit/d94615bdae9560428ec5a8753c7275b610a7f585))
* **dataset:** decompose PhotoDetailView and DatasetStudio ([#39](https://github.com/itsrodio/lora-studio/issues/39)) ([c8e1b14](https://github.com/itsrodio/lora-studio/commit/c8e1b14fbaa2ef3953507b8323eec7970acd4011))
* **settings:** decompose SettingsModal and ModelsStorageSection ([#36](https://github.com/itsrodio/lora-studio/issues/36)) ([1d13335](https://github.com/itsrodio/lora-studio/commit/1d1333546609ec784c340dc6537bcb8d5253c2db))
* **training:** decompose TrainingStudio and TrainingMonitor ([#37](https://github.com/itsrodio/lora-studio/issues/37)) ([68b8bc6](https://github.com/itsrodio/lora-studio/commit/68b8bc63ef3d785d54b1f44c8b8a783b700ad55a))
* **web:** decompose api client, jobs dock, and system dashboard ([#34](https://github.com/itsrodio/lora-studio/issues/34)) ([ec9eae0](https://github.com/itsrodio/lora-studio/commit/ec9eae04eae389a7d99acc4889d636116d394d0d))


### ⚙️ CI

* **release:** pass releaseId to tauri-action to preserve release notes ([#30](https://github.com/itsrodio/lora-studio/issues/30)) ([5731dee](https://github.com/itsrodio/lora-studio/commit/5731dee07b5feabaf45a9eafc17a707282e23827))

## [1.1.0](https://github.com/itsrodio/lora-studio/compare/v1.0.0...v1.1.0) (2026-12-15)


### 🚀 Features

* **system:** add hardware capability engine, speed/quality profiles, and advanced mode ([#24](https://github.com/itsrodio/lora-studio/issues/24)) ([421051d](https://github.com/itsrodio/lora-studio/commit/421051d100c27ab7cea4979bcba0849cd8b94193))
* **system:** add sanitized diagnostic bundle and GitHub issue prefill ([#25](https://github.com/itsrodio/lora-studio/issues/25)) ([0893f4f](https://github.com/itsrodio/lora-studio/commit/0893f4fb96bfabc458d854d2bdfb4f4dd8906f35))
* **training:** add managed ai-toolkit installer, health checks, and run lifecycle ([#22](https://github.com/itsrodio/lora-studio/issues/22)) ([de363f7](https://github.com/itsrodio/lora-studio/commit/de363f7f33310eb4055e07013257323a2a6fa3ad))
* **training:** add preflight checks, persistent logs, and troubleshooting diagnostics ([#23](https://github.com/itsrodio/lora-studio/issues/23)) ([661dc77](https://github.com/itsrodio/lora-studio/commit/661dc77b74363313bc8161334b136e3e03b31aa9))


### 🐛 Bug Fixes

* **security:** resolve CodeQL path injection, regex, and CI permission alerts ([#21](https://github.com/itsrodio/lora-studio/issues/21)) ([aee1a3f](https://github.com/itsrodio/lora-studio/commit/aee1a3f45d91fcc5f3f06b59a30dd12b92d39ce4))
* **security:** sanitize training job paths in resume_job ([#27](https://github.com/itsrodio/lora-studio/issues/27)) ([6c7c7cf](https://github.com/itsrodio/lora-studio/commit/6c7c7cf0da624059510296ef67fd8882f6beab4f))


### 🎨 UI

* **dataset:** move collection close action to top toolbar and add breadcrumb ([#26](https://github.com/itsrodio/lora-studio/issues/26)) ([6282e02](https://github.com/itsrodio/lora-studio/commit/6282e0211da8644822c4b6b4fab427a8375e5ec5))


### ⚙️ CI

* **release:** set tauriScript to pnpm exec tauri for desktop builds ([#14](https://github.com/itsrodio/lora-studio/issues/14)) ([9573427](https://github.com/itsrodio/lora-studio/commit/9573427782f6cd117f973cdfaef8732ebe039fe8))

## 1.0.0 (2026-12-13)


### 🚀 Features

* implement core MVP for dataset studio, training, and system dashboard ([#6](https://github.com/itsrodio/lora-studio/issues/6)) ([0ee2e2f](https://github.com/itsrodio/lora-studio/commit/0ee2e2f2a24f5200393ac0f629fbdbc70e49ece6))
* **ui:** add custom app icons, favicon, and clean studio header ([#8](https://github.com/itsrodio/lora-studio/issues/8)) ([0e55180](https://github.com/itsrodio/lora-studio/commit/0e551809a60df23d3efb2d8b86dc02669e3067ad))


### 🐛 Bug Fixes

* **backend:** normalize whole-number floats in OpenAPI export for release-please ([#7](https://github.com/itsrodio/lora-studio/issues/7)) ([8049763](https://github.com/itsrodio/lora-studio/commit/804976375c324cac5bb1cbb44277e0b2373c53b0))


### 📚 Documentation

* add README, MIT license, contributing guide, and issue templates ([#9](https://github.com/itsrodio/lora-studio/issues/9)) ([0975932](https://github.com/itsrodio/lora-studio/commit/097593238e1511c30da2087c1e05e3ef99a747c3))


### ⚙️ CI

* **release:** add thin installer workflow, updater config, and node 26 ([#1](https://github.com/itsrodio/lora-studio/issues/1)) ([cbd363d](https://github.com/itsrodio/lora-studio/commit/cbd363dfb69f97c0be0d98b3e833761bafc98101))
* **release:** bump lockfiles in release-please and ignore generated files in oxfmt ([#3](https://github.com/itsrodio/lora-studio/issues/3)) ([b924f7d](https://github.com/itsrodio/lora-studio/commit/b924f7d809db97b24df64bfe3d3e4325eea221c7))
