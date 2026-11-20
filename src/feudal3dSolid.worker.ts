import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { checkHoleBlockage, checkInterferences, evaluateNativeBody, travelRange, type InterferenceMesh, type TravelRangeRequest } from "./feudal3dSolidKernel";
import type { NativeBody } from "./feudal3dNative";

const ready=Module({locateFile:()=>wasmUrl}).then(kernel=>{kernel.setup();return kernel;});
self.onmessage=async(event:MessageEvent<{id:number;body?:NativeBody;interference?:InterferenceMesh[];travel?:TravelRangeRequest;holes?:NativeBody[]}>)=>{
  const {id,body,interference,travel,holes}=event.data;
  try{
    const kernel=await ready;
    if(travel)self.postMessage({id,result:travelRange(kernel,travel)});
    else if(holes)self.postMessage({id,result:checkHoleBlockage(kernel,holes)});
    else if(interference)self.postMessage({id,result:checkInterferences(kernel,interference)});
    else if(body)self.postMessage({id,result:evaluateNativeBody(kernel,body)});
    else throw new Error("缺少实体计算数据");
  } catch(error){self.postMessage({id,error:error instanceof Error?error.message:String(error)});}
};
