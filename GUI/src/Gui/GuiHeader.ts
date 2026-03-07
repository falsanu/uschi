import { Weather } from '../Applications/Weather';

import {
    LedMatrixInstance,
    Font
} from 'rpi-led-matrix';

type GuiHeaderOptions = {
    displayTime: boolean,
    displayDate: boolean,
    timeDateToggleTime: number,
    showWeather?: boolean
}

export class GuiHeader {
    private displayTime: boolean
    private displayDate: boolean
    private timeDateToggleTime: number
    private showWeather: boolean
    private weather: Weather | null
    private fonts:any;

    private font = new Font(
        'spleen-5x8.bdf',
        `${process.cwd()}/../GUI/fonts/spleen-5x8.bdf`
    );

    constructor(options: GuiHeaderOptions, fonts:any) {
        this.displayTime = options.displayTime || false;
        this.displayDate = options.displayDate || false;
        this.timeDateToggleTime = options.timeDateToggleTime || 5000
        this.showWeather = options.showWeather || false
        this.weather = null
        this.fonts = fonts;

        if (!this.displayDate && !this.displayTime) {
            return
        }

        if (this.displayDate && this.displayTime) {
            // start with display the time
            this.displayDate = false;
            setInterval(() => {
                this.displayDate = !this.displayDate
                this.displayTime = !this.displayTime
            }, this.timeDateToggleTime)
        }
        
        


        if (this.showWeather) {
            this.weather = new Weather()
        }
    }

   
    draw = (matrix: LedMatrixInstance) => {

        /**
         * Draw the Time 
         */
        let output = "";
        const now = new Date();
        matrix.fgColor(0xffffff);
        matrix.font(this.fonts.textFont);
        if (this.displayDate) {
            output = now.toLocaleDateString('de-DE', {
                year: '2-digit',
                month: '2-digit',
                day: '2-digit',
            });
        }
        if (this.displayTime) {
            output = now.toLocaleString('de-DE', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
            });
        }
        matrix.drawText(output, 150, 14);


        /**
         * Draw the Weather
         */
        if (this.weather) {
            this.weather.draw(matrix)
        }

    }

}