import { Module, Renderer, DrawArea, FontInstance } from "@uschi/renderer";

export type LessonPlan = {
  name: string;
  plan: string[][];
  appointments?: string[];
};

/**
 * The School module: shows the kids' lesson plans, alternating between
 * them. Plans live in display/data/lesson-plans.json - editing them
 * needs no rebuild, only a service re-switch. The data file replaces
 * the hard-coded plans that had drifted apart across four copies.
 */
export class SchoolModule implements Module {
  readonly name = "school";
  private kids: LessonPlan[];
  private titleFont: FontInstance;
  private smallFont: FontInstance;
  private startedAt: number | null = null;
  private readonly switchAfterMs: number;

  constructor(
    kids: LessonPlan[],
    fonts: { titleFont: FontInstance; smallFont: FontInstance },
    secondsPerKid = 15
  ) {
    if (!kids.length) {
      throw new Error("SchoolModule needs at least one kid in the lesson plans");
    }
    this.kids = kids;
    this.titleFont = fonts.titleFont;
    this.smallFont = fonts.smallFont;
    this.switchAfterMs = secondsPerKid * 1000;
  }

  async start(): Promise<void> {
    this.startedAt = null;
  }

  draw(renderer: Renderer, area: DrawArea): void {
    // wall-clock switching (modules run at different frame rates)
    const now = Date.now();
    if (this.startedAt === null) {
      this.startedAt = now;
    }
    const kidIndex =
      Math.floor((now - this.startedAt) / this.switchAfterMs) % this.kids.length;
    const kid = this.kids[kidIndex];

    renderer.font(this.titleFont);
    renderer.fgColor(0xb60040);
    const nameWidth = this.titleFont.stringWidth(kid.name);
    renderer.drawText(
      kid.name,
      area.x + Math.floor((area.width - nameWidth) / 2),
      area.y
    );

    const nameHeight = this.titleFont.height();
    const boxWidth = Math.floor(area.width / kid.plan[0].length);
    const boxHeight = Math.floor((area.height - nameHeight) / kid.plan.length);
    const top = area.y + nameHeight + 1;

    renderer.font(this.smallFont);
    const textHeight = this.smallFont.height();
    kid.plan.forEach((row, hourIndex) => {
      row.forEach((day, dayIndex) => {
        const x0 = area.x + dayIndex * boxWidth;
        const y0 = top + hourIndex * boxHeight;
        renderer.fgColor(0x075078);
        renderer.drawRect(x0, y0, boxWidth, boxHeight);
        const textWidth = this.smallFont.stringWidth(day);
        renderer.fgColor(0xffffff);
        renderer.drawText(
          day,
          x0 + Math.floor((boxWidth - textWidth) / 2),
          y0 + Math.floor((boxHeight - textHeight) / 2)
        );
      });
    });
  }
}
