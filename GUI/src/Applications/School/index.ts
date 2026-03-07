
import { LedMatrixInstance } from 'rpi-led-matrix';
import { GuiApplicationInterface } from '../Application.interface';
import { FontInstance } from 'rpi-led-matrix/dist/types';


export class School implements GuiApplicationInterface { // add Class extend for HUD-Service later

    private kids: any;
    private kid: any;

    private smallFont: FontInstance;
    private font: FontInstance;
    private fonts:any;

    constructor(kid: any, fonts:any) {
        this.kid = kid;
        this.fonts = fonts;
        this.font = this.fonts.titleFont
        this.smallFont = this.fonts.smallFont
    }


    // drawToMatrix(matrix: LedMatrixInstance, x:number = 0, y:number = 0, width:number = 184, height:number = 0) {
    drawToMatrix(matrix: LedMatrixInstance, x1 = 0, y1 = 0, x2 = 0, y2 = 0) {

        // console.log("School: changing font here")
        matrix.font(this.font);
        matrix.fgColor(0xb60040);
        const width = x2 - x1;
        const height = y2 - y1;

        // NAME
        const nameWidth = this.font.stringWidth(this.kid.name);
        const nameHeight = this.font.height();
        matrix.drawText(this.kid.name, x1 + (Math.floor((width - nameWidth) / 2)), y1);

        let boxWidth = Math.floor((width - x1) / this.kid.plan[0].length);//38; // calculate later from Matrix-Width (38 works for fullscreen plan)
        let boxHeight = Math.floor((height - (nameHeight)) / this.kid.plan.length); // calculate later from Matrix-Height (14 works for fullscreen plan)

        y1 = y1 + nameHeight + 1;
        // console.log("School: changing font here")
        matrix.font(this.smallFont);
        const textHeight = this.smallFont.height();
        // KIND
        this.kid.plan.map((row: string[], hourIndex: number) => { // y-value
            row.map((day, dayIndex) => {
                // write Day
                const x0 = (dayIndex * boxWidth) + x1;
                const y0 = (hourIndex * boxHeight) + y1;
                matrix.fgColor(0x075078);
                matrix.drawRect(x0, y0, boxWidth, boxHeight);
                const textWidth = this.smallFont.stringWidth(day);
                const textX = x0 + (Math.floor((boxWidth - textWidth) / 2))
                const textY = y0 + (Math.floor(boxHeight - textHeight) / 2)
                matrix.fgColor(0xffffff);
                matrix.drawText(day, textX, textY);

            })
        })
    }

}
