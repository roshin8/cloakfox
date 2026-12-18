"""Production worklet mask: official SipHash vectors and privacy/audio contracts."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]


class WorkletMask(unittest.TestCase):
    def test_vectors_and_block_contract(self):
        fixture=json.loads((ROOT/'tests/fingerprint/siphash24-vectors.json').read_text())
        vectors=fixture['siphash24_64']
        extended=','.join('{'+n+',UINT64_C(0x'+v+')}' for n,v in fixture['extendedReferenceVectors'].items())
        expected=','.join('UINT64_C(0x'+v+')' for v in vectors)
        source=r'''
#include "CloakfoxAudioWorkletMask.hpp"
#include <cassert>
#include <array>
#include <cstring>
#include <limits>
using namespace CloakfoxAudioWorklet;
int main(){
 const uint64_t expected[]={VECTORS};
 for(size_t length=0;length<64;++length){
  SipHash24 hash({UINT64_C(0x0706050403020100),UINT64_C(0x0f0e0d0c0b0a0908)});
  for(size_t i=0;i<length;++i)hash.WriteByte(uint8_t(i));
  assert(hash.Finish()==expected[length]);
 }
 struct Vector {size_t length;uint64_t expected;};
 const Vector extended[]={EXTENDED};
 for(const auto& vector:extended){
  for(unsigned prefix:{0u,3u}){
   SipHash24 hash({UINT64_C(0x0706050403020100),UINT64_C(0x0f0e0d0c0b0a0908)});
   size_t offset=0;for(;offset<prefix;++offset)hash.WriteByte(uint8_t(offset));
   for(;offset+8<=vector.length;offset+=8){uint64_t word=0;for(unsigned i=0;i<8;++i)word|=uint64_t(uint8_t(offset+i))<<(8*i);hash.WriteWord(word);}
   for(;offset<vector.length;++offset)hash.WriteByte(uint8_t(offset));
   assert(hash.Finish()==vector.expected);
  }
 }
 auto mask=Mask::Protected({123,456});auto other=Mask::Protected({123,457});
 std::array<float,128> raw,first,repeat,constant;constant.fill(1);
 for(size_t i=0;i<128;++i)raw[i]=float(int(i%39)-19)/21;
 first=raw;repeat=raw;mask.Protect(first.data(),128,256,0,1);mask.Protect(repeat.data(),128,256,0,1);
 assert(first==repeat&&first!=raw);
 auto changed=raw;other.Protect(changed.data(),128,256,0,1);assert(changed!=first);
 for(auto metadata:{std::array<uint64_t,3>{257,0,1},{256,1,1},{256,0,2}}){
  changed=raw;mask.Protect(changed.data(),128,metadata[0],metadata[1],metadata[2]);assert(changed!=first);
 }
 mask.Protect(constant.data(),128,256,0,1);
 double originalError=0,recoveredError=0;
 for(size_t i=0;i<128;++i){
  assert(raw[i]==0?first[i]==0:(first[i]*raw[i]>0 && std::abs(first[i])<=std::abs(raw[i]) && std::abs(double(first[i])-raw[i])<=std::abs(raw[i])*1.1e-6));
  originalError=std::max(originalError,std::abs(double(first[i])-raw[i]));
  recoveredError=std::max(recoveredError,std::abs(double(first[i])/constant[i]-raw[i]));
 }
 assert(recoveredError>.3*originalError);
 std::array<float,8> special={0.f,-0.f,std::numeric_limits<float>::denorm_min(),-std::numeric_limits<float>::denorm_min(),std::numeric_limits<float>::infinity(),-std::numeric_limits<float>::infinity(),std::numeric_limits<float>::quiet_NaN(),std::numeric_limits<float>::max()};
 auto previous=special;mask.Protect(special.data(),special.size(),0,0,0);
 assert(std::memcmp(special.data(),previous.data(),7*sizeof(float))==0);
 assert(std::isfinite(special[7]) && special[7]<=previous[7]);
 auto native=Mask::Native();assert(!native.RequiresProtection());
 previous=special;native.Protect(special.data(),special.size(),0,0,0);assert(std::memcmp(special.data(),previous.data(),sizeof(special))==0);
 auto unavailable=Mask::Unavailable();assert(unavailable.RequiresProtection());unavailable.Protect(special.data(),special.size(),0,0,0);
 for(auto sample:special)assert(sample==0);
}
'''.replace('VECTORS',expected).replace('EXTENDED',extended)
        with tempfile.TemporaryDirectory(prefix='worklet-mask-unit-') as tmp:
            p=Path(tmp);(p/'test.cpp').write_text(source)
            build=subprocess.run(['clang++','-O2','-std=c++17','-I',str(ROOT/'additions/cloakcfg'),str(p/'test.cpp'),'-o',str(p/'test')],capture_output=True,text=True)
            self.assertEqual(build.returncode,0,build.stderr)
            run=subprocess.run([str(p/'test')],capture_output=True,text=True,timeout=10)
            self.assertEqual(run.returncode,0,run.stderr)


if __name__=='__main__':
    unittest.main()
