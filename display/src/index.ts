import * as fs from "fs";
import * as path from "path";
import { Module } from "@uschi/renderer";
import { RealRenderer, RealClock, loadFont } from "@uschi/renderer/dist/real";
import { DisplayHeader } from "./header";
import { SchoolModule, LessonPlan } from "./modules/school";

/**
 * The Display: the single child process that hosts all Modules.
 * Started by the Core with a module argument:
 *   node display/dist/index.js --module=school
 * Switching modules = the Core respawns this process with another
 * argument (deliberately no in-process switching; see issue #10).
 */

const HEADER_HEIGHT = 24;
const FOOTER_HEIGHT = 10;
const PADDING = 3;

function loadLessonPlans(): LessonPlan[] {
  const file = path.resolve(__dirname, "..", "data", "lesson-plans.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(data.kids) || !data.kids.length) {
    throw new Error(`No kids in ${file}`);
  }
  return data.kids;
}

/** The module registry: grows module by module during Step 4. */
function buildRegistry(): Record<string, () => Module> {
  const fonts = {
    titleFont: loadFont("spleen-8x16.bdf"),
    textFont: loadFont("spleen-5x8.bdf"),
    smallFont: loadFont("4x6.bdf"),
  };
  return {
    school: () => new SchoolModule(loadLessonPlans(), fonts),
  };
}

async function main(): Promise<void> {
  const arg = process.argv.find((a) => a.startsWith("--module="));
  const moduleName = arg ? arg.split("=")[1] : "school";

  const registry = buildRegistry();
  const factory = registry[moduleName];
  if (!factory) {
    console.error(`Unknown module: ${moduleName}. Known: ${Object.keys(registry).join(", ")}`);
    process.exit(1);
  }

  const renderer = new RealRenderer();
  const clock = new RealClock(renderer);
  const header = new DisplayHeader({
    titleFont: loadFont("spleen-8x16.bdf"),
    textFont: loadFont("spleen-5x8.bdf"),
  });
  const module = factory();
  await module.start();

  let frame = 0;
  clock.start(() => {
    frame++;
    // brightness 20: the value every stable service runs at; 100 sags
    // the bench PSU (deploy/README.md, power finding)
    renderer.clear().brightness(20);
    header.draw(renderer, frame);
    module.draw(renderer, {
      x: PADDING,
      y: HEADER_HEIGHT + PADDING,
      width: renderer.width() - 2 * PADDING,
      height: renderer.height() - FOOTER_HEIGHT - HEADER_HEIGHT - 2 * PADDING,
    });
  });

  console.log(`[display] running module: ${module.name}`);
}

main().catch((error) => {
  console.error("[display] fatal:", error);
  process.exit(1);
});
