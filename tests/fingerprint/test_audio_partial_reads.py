"""Compile the production transformation; slices must preserve its full-read bytes."""
from pathlib import Path
import subprocess,tempfile,unittest
ROOT=Path(__file__).resolve().parents[2]
class AudioPartialReads(unittest.TestCase):
 def test_protected_slices_are_identical_to_full_read(self):
  source=(ROOT/'firefox-src/dom/base/AudioFingerprintManager.cpp').read_text()
  start=source.index('/* static */ void\nAudioFingerprintManager::ApplyTransformation(')
  # Include skip-ahead helper when present.
  helper=source.find('static uint32_t AdvanceAudioState(')
  if helper>=0:start=helper
  end=source.index('/* static */ void\nAudioFingerprintManager::ApplyTransformationToBytes',start)
  body=source[start:end]
  if 'uint32_t offset' not in body:
   body=body.replace('uint32_t seed) {','uint32_t seed, uint32_t offset) {',1)
  code=r'''
#include <cstdint>
#include <vector>
#include <cassert>
#include <cstring>
struct AudioFingerprintManager {static void ApplyTransformation(float*,uint32_t,uint32_t,uint32_t=0);};
''' + body + r'''
void legacy(std::vector<float>& v,uint32_t seed){if(!seed)return;uint32_t state=seed;for(auto& value:v){state=state*1664525u+1013904223u;float n=float(state)/4294967295.0f;float base=0.996f+n*0.008f;float adjustment=(n*n-0.5f)*0.002f;value*=base+adjustment;}}
int main(){
 for(uint32_t seed:{0u,1u,123456u,UINT32_MAX}){
  std::vector<float> raw(8192);for(size_t i=0;i<raw.size();++i)raw[i]=float(int(i%39)-19)/23.f;
  auto full=raw,old=raw;AudioFingerprintManager::ApplyTransformation(full.data(),full.size(),seed);legacy(old,seed);assert(full==old);
  for(uint32_t offset:{0u,1u,17u,128u,4095u,8191u}){
   auto slice=std::vector<float>(raw.begin()+offset,raw.end());AudioFingerprintManager::ApplyTransformation(slice.data(),slice.size(),seed,offset);
   assert(std::memcmp(slice.data(),full.data()+offset,slice.size()*sizeof(float))==0);
  }
 }
 float zero=0;AudioFingerprintManager::ApplyTransformation(&zero,1,17,UINT32_MAX);assert(zero==0);
 AudioFingerprintManager::ApplyTransformation(nullptr,2,17,UINT32_MAX);
 float untouched=.5;AudioFingerprintManager::ApplyTransformation(&untouched,0,17,UINT32_MAX);assert(untouched==.5);
}
'''
  with tempfile.TemporaryDirectory() as t:
   p=Path(t);(p/'t.cpp').write_text(code)
   c=subprocess.run(['clang++','-std=c++17',str(p/'t.cpp'),'-o',str(p/'t')],capture_output=True,text=True);self.assertEqual(c.returncode,0,c.stderr)
   r=subprocess.run([str(p/'t')],capture_output=True,text=True,timeout=10);self.assertEqual(r.returncode,0,r.stderr)

if __name__=='__main__':unittest.main()
