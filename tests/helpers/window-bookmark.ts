/** The chapter token's last owner is a registered closure. The later
 * bookmark writer must see the route selected by its finalizer. */
export const windowBookmark = String.raw`
var notebookPath="savedata/window-bookmark.txt";
var opened=Storages.isExistentStorage(notebookPath)?[].load(notebookPath,"utf-8")[0]:"new";
var route=99,sequence="",writes=0;
var chapter=new Window(),notebook=new Window();
chapter.caption="Reading";chapter.setPos(0,0);chapter.setInnerSize(208,112);
notebook.caption=opened=="new"?"Notebook":"Reopened "+opened;
notebook.setPos(252,0);notebook.setInnerSize(228,112);
class PageSeal {
  function finalize(){global.sequence+="seal,";}
}
class ChapterTicket {
  var selected;
  function ChapterTicket(n){selected=n;}
  function finalize(){global.route=selected;global.sequence+="ticket,";}
}
class BookmarkWriter {
  function finalize(){
    global.sequence+="save";
    var row=global.route+"|"+global.sequence;
    [row].save(global.notebookPath,"utf-8");
    global.writes++;
    global.notebook.caption="Saved "+global.route;
  }
}
function openPage(w){
  var seal=new PageSeal(),ticket=new ChapterTicket(7);
  var entry=seal incontextof ticket;
  w.add(entry);w.add(entry);
  w.add(new BookmarkWriter());
}
function paper(w,color){
  var image=new Layer(w,null);
  image.setSize(w.innerWidth,w.innerHeight);image.fillRect(0,0,w.innerWidth,w.innerHeight,color);
  image.visible=true;w.add(image);
  return image;
}
openPage(chapter);
System.doCompact(clIdle);
var pageImage=paper(chapter,0xff28435b),bookImage=paper(notebook,0xff8c6743);
chapter.visible=true;notebook.visible=true;
function readBookmark(){
  return [int(global.Window.mainWindow===null),int(isvalid chapter),int(isvalid pageImage),
          int(isvalid notebook),int(isvalid bookImage),writes,[].load(notebookPath,"utf-8")[0]].join("|");
}
`
