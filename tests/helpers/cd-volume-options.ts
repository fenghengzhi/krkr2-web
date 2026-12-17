/** Shared with the unmodified Windows player. No media is opened, so the
 * original player has no drive or system mixer to reconfigure. */
export const cdVolumeSource = String.raw`
function cdVolumeReport(){
 var result=[System.getArgument("-cdvol")];
 System.assignMessage("TVPCommandLineParamIgnoredAndDefaultUsed","rejected(%1,%2)");
 try{var bad=new CDDASoundBuffer(null);result.add("accepted");invalidate bad;}
 catch(e){result.add(e.message);}
 System.setArgument("-cdvol","other");
 System.assignMessage("TVPCommandLineParamIgnoredAndDefaultUsed","retry(%1,%2)");
 try{var again=new CDDASoundBuffer(null);result.add("accepted");invalidate again;}
 catch(e){result.add(e.message);}
 System.setArgument("-cdvol","direct");
 var first=new CDDASoundBuffer(null);
 result.add(first.volume);result.add(first.volume2);
 first.volume=4295017305;first.volume2=4295000635;
 result.add(first.volume);result.add(first.volume2);
 first.volume=4294967295;first.volume2=100001;
 result.add(first.volume);result.add(first.volume2);
 invalidate first;
 System.setArgument("-cdvol","late");
 var next=new CDDASoundBuffer(null);
 result.add(System.getArgument("-cdvol"));result.add(next.volume);result.add(next.volume2);
 invalidate next;
 return result.join("|");
}
`
export const cdVolumeExpected = 'DIRECT|rejected(-cdvol,DIRECT)|retry(-cdvol,other)|100000|100000|50009|33339|0|100000|late|100000|100000'
