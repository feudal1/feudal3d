import type { NativeBody, EvaluatedBody } from "./feudal3dNative";
import type { HoleBlockageHit, InterferenceCheckResult, InterferenceMesh, TravelRangeRequest, TravelRangeResult } from "./feudal3dSolidKernel";

export class Feudal3dSolidClient {
  private worker:Worker|null=null;
  private sequence=0;
  private pending=new Map<number,{resolve:(result:any)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>}>();
  private request<T>(payload:{body?:NativeBody;interference?:InterferenceMesh[];travel?:TravelRangeRequest;holes?:NativeBody[]}):Promise<T>{
    if(!this.worker){
      this.worker=new Worker(new URL("./feudal3dSolid.worker.ts",import.meta.url),{type:"module"});
      this.worker.onmessage=({data})=>{const entry=this.pending.get(data.id);if(!entry)return;clearTimeout(entry.timer);this.pending.delete(data.id);if(data.error)entry.reject(new Error(data.error));else entry.resolve(data.result);};
      this.worker.onerror=()=>this.dispose("Feudal3D 实体计算启动失败，请刷新后重试");
    }
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.dispose("实体运算超时，修改未保存"),120000);
      this.pending.set(id,{resolve,reject,timer});
      try{this.worker!.postMessage({id,...payload});}
      catch(error){clearTimeout(timer);this.pending.delete(id);reject(error instanceof Error?error:new Error(String(error)));}
    });
  }
  evaluate(body:NativeBody):Promise<EvaluatedBody>{return this.request({body:{...body,evaluated:undefined}});}
  checkInterferences(meshes:InterferenceMesh[]):Promise<InterferenceCheckResult>{return this.request({interference:meshes});}
  checkHoles(bodies:NativeBody[]):Promise<HoleBlockageHit[]>{return this.request({holes:bodies});}
  travelRange(request:TravelRangeRequest):Promise<TravelRangeResult>{return this.request({travel:request});}
  dispose(message="已取消实体运算"){
    this.worker?.terminate();this.worker=null;
    for(const entry of this.pending.values()){clearTimeout(entry.timer);entry.reject(new Error(message));}
    this.pending.clear();
  }
}
