let currentChat = null;

async function createNewChat(){
    const res = await fetch("/new_chat");
    const data = await res.json();
    currentChat = data.chat_id;
    loadChats();
    document.getElementById("messages").innerHTML = "";
}

async function loadChats(){
    const res = await fetch("/get_chats");
    const chats = await res.json();
    const list = document.getElementById("chatList");
    list.innerHTML = "";
    chats.forEach(chat=>{
        list.innerHTML += `<div onclick="loadChat('${chat._id}')">${chat._id}</div>`;
    });
}

async function loadChat(id){
    currentChat = id;
    const res = await fetch("/get_chat/"+id);
    const chat = await res.json();
    const messagesDiv = document.getElementById("messages");
    messagesDiv.innerHTML = "";
    chat.messages.forEach(m=>{
        messagesDiv.innerHTML += `<div><b>${m.role}:</b> ${m.content}</div>`;
    });
}

async function sendMessage(){
    const input = document.getElementById("messageInput");
    const message = input.value;
    input.value = "";

    const res = await fetch("/send", {
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({message, chat_id:currentChat})
    });

    const data = await res.json();
    loadChat(currentChat);
}

loadChats();