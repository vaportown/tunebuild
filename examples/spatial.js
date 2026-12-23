import {createVoices} from 'https://tune.build/sdk/v0/voice.js'

// Call this from a click. Browsers start sound only after one.
export async function greet(position, mouth) {
  const context = new AudioContext()
  const voices = await createVoices(context)
  const panner = new PannerNode(context, {
    panningModel: 'HRTF', refDistance: 1.5,
    positionX: position.x, positionY: position.y, positionZ: position.z
  })
  panner.connect(context.destination)

  const phrase = await voices.prepare('Over here, by the harbor.')
  const take = phrase.play({destination: panner})
  const frame = () => {
    const phone = take.phone()          // null in a pause
    mouth.open = phone ? phone.open : 0 // 0 closed, 1 wide
    mouth.round = phone ? phone.round : 0
    if (take.playing) requestAnimationFrame(frame)
  }
  frame()
  await take.ended
}
