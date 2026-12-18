import sharp from 'sharp'
import { readdirSync } from 'node:fs'
const android = 'android/app/src/main/res/',
  ios = 'ios/App/App/Assets.xcassets/'
const write = async (path, size, scale = 1) => {
  const logo = await sharp('public/logo.svg', { density: 1200 })
    .resize(Math.round(size * scale))
    .png()
    .toBuffer()
  await sharp({
    create: { width: size, height: size, channels: 3, background: '#0b0b0e' },
  })
    .composite([{ input: logo }])
    .png()
    .toFile(path)
}
await write(ios + 'AppIcon.appiconset/AppIcon-512@2x.png', 1024, 0.64)
for (const file of readdirSync(ios + 'Splash.imageset'))
  if (file.endsWith('.png'))
    await write(ios + 'Splash.imageset/' + file, 1024, 0.2)
for (const file of readdirSync(android, { recursive: true })) {
  if (!file.endsWith('.png')) continue
  const { width, height } = await sharp(android + file).metadata()
  if (file.includes('splash'))
    await write(android + file, Math.min(width, height, 768), 0.21)
  if (file.includes('ic_launcher'))
    await write(
      android + file,
      width,
      file.includes('foreground') ? 0.51 : 0.72,
    )
}
