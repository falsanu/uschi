import * as Jimp from "jimp";

type imageToIconOptions = {
  pathToImage: string;
  targetWidth: number;
  targetHeight: number;
  crop?: boolean;
};

/**
 * Reads an image into a pixel array the Renderer can draw with setPixel.
 * Fixes from the six copy-paste originals: the init promise now REJECTS
 * on errors (it used to hang forever), the image is fitted into
 * targetWidth x targetHeight (it used to ignore targetHeight), and the
 * alpha channel is included so modules can skip transparent pixels.
 */
export class ImageToIcon {
  private pathToImage: string;
  private targetWidth: number;
  private targetHeight: number;
  private pixelData: Array<Array<{ r: number; g: number; b: number; a: number }>> = [];
  private image: any = null;
  private crop: boolean = true;

  constructor(options: imageToIconOptions) {
    this.pathToImage = options.pathToImage;
    this.targetWidth = options.targetWidth;
    this.targetHeight = options.targetHeight;
    if (options.crop === false) {
      this.crop = options.crop;
    }
  }

  async init(): Promise<void> {
    try {
      this.image = await Jimp.read(this.pathToImage);
      if (this.crop) {
        this.image.autocrop();
      }
      this.image.contain(this.targetWidth, this.targetHeight);
    } catch (error) {
      this.image = null;
      throw error;
    }
  }

  async getPixelArrayAsync(): Promise<Array<Array<{ r: number; g: number; b: number; a: number }>>> {
    if (!this.image) {
      await this.init();
    }
    const data: Array<Array<{ r: number; g: number; b: number; a: number }>> = [];
    const that = this.image;
    await new Promise<void>((resolve, reject) => {
      try {
        that.scan(
          0,
          0,
          that.bitmap.width,
          that.bitmap.height,
          (x: number, y: number, idx: number) => {
            if (!data[x]) {
              data[x] = [];
            }
            data[x][y] = {
              r: that.bitmap.data[idx + 0],
              g: that.bitmap.data[idx + 1],
              b: that.bitmap.data[idx + 2],
              a: that.bitmap.data[idx + 3],
            };
          },
          () => resolve()
        );
      } catch (e) {
        reject(e);
      }
    });
    this.pixelData = data;
    return data;
  }

  async getPixelArray() {
    if (this.pixelData.length > 0) {
      return this.pixelData;
    }
    return this.getPixelArrayAsync();
  }
}
