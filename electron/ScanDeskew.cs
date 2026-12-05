using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;

public static class ScanDeskew
{
    public static float EstimateAngle(Image page)
    {
        const int sampleWidth = 600;
        int sampleHeight = (int)Math.Round((double)page.Height * sampleWidth / page.Width);
        if (page.Width < 100 || sampleHeight < 100 || sampleHeight > 1800)
            return 0;

        var ink = new List<Point>();
        using (var thumbnail = new Bitmap(sampleWidth, sampleHeight))
        {
            using (var graphics = Graphics.FromImage(thumbnail))
            {
                graphics.Clear(Color.White);
                graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
                graphics.DrawImage(page, 0, 0, sampleWidth, sampleHeight);
            }

            // Ignore the outside 5% of the image, where feeder shadows can dominate.
            for (int y = sampleHeight / 20; y < sampleHeight * 19 / 20; y++)
            {
                for (int x = sampleWidth / 20; x < sampleWidth * 19 / 20; x++)
                {
                    var color = thumbnail.GetPixel(x, y);
                    if (color.R * 3 + color.G * 6 + color.B < 1850)
                        ink.Add(new Point(x, y));
                }
            }
        }

        if (ink.Count < 400 || ink.Count > sampleWidth * sampleHeight / 3)
            return 0;

        double baseline = Score(ink, sampleHeight, 0);
        double bestScore = baseline;
        float bestAngle = 0;
        for (int step = -20; step <= 20; step++)
        {
            if (step == 0)
                continue;
            float angle = step * 0.25f;
            double score = Score(ink, sampleHeight, angle);
            if (score > bestScore)
            {
                bestScore = score;
                bestAngle = angle;
            }
        }

        if (Math.Abs(bestAngle) < 0.5f || bestScore < baseline * 1.12)
            return 0;
        return bestAngle;
    }

    public static bool CanRotateAtFullSize(Image page, float angle)
    {
        const int width = 360;
        int height = (int)Math.Round((double)page.Height * width / page.Width);
        if (height < 60 || height > 1800)
            return false;

        double radians = -angle * Math.PI / 180;
        double cosine = Math.Cos(radians);
        double sine = Math.Sin(radians);
        using (var thumbnail = new Bitmap(width, height))
        {
            using (var graphics = Graphics.FromImage(thumbnail))
            {
                graphics.Clear(Color.White);
                graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
                graphics.DrawImage(page, 0, 0, width, height);
            }

            for (int y = 0; y < height; y++)
            {
                double dy = y + 0.5 - height / 2.0;
                for (int x = 0; x < width; x++)
                {
                    double dx = x + 0.5 - width / 2.0;
                    double rotatedX = dx * cosine - dy * sine + width / 2.0;
                    double rotatedY = dx * sine + dy * cosine + height / 2.0;
                    if (rotatedX >= 1 && rotatedX < width - 1 && rotatedY >= 1 && rotatedY < height - 1)
                        continue;
                    var color = thumbnail.GetPixel(x, y);
                    if (color.R * 3 + color.G * 6 + color.B < 2350)
                        return false;
                }
            }
        }

        return true;
    }

    private static double Score(List<Point> ink, int height, float angle)
    {
        double slope = Math.Tan(angle * Math.PI / 180);
        var rows = new int[height + 120];
        foreach (var point in ink)
            rows[point.Y + 60 - (int)Math.Round(slope * point.X)]++;

        double score = 0;
        for (int row = 1; row < rows.Length; row++)
        {
            int difference = rows[row] - rows[row - 1];
            score += difference * difference;
        }
        return score;
    }
}
